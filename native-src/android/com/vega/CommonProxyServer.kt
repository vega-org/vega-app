package com.vega

import android.os.Handler
import android.os.Looper
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.util.Collections
import java.util.UUID
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

object CommonProxyServer {
    private const val TAG = "CommonProxyServer"
    private const val MAX_RELAY_ENTRIES = 8192
    private const val MAX_HEADER_LINE_BYTES = 16 * 1024
    private const val MAX_HEADERS = 128
    private val HLS_URI_ATTR_REGEX = Regex("""URI="([^"]+)"""")

    private data class RelayEntry(
        val url: String,
        val headers: Map<String, String>,
    )

    private val relayKeyToId = java.util.concurrent.ConcurrentHashMap<RelayEntry, String>()
    private val relayMap: MutableMap<String, RelayEntry> = Collections.synchronizedMap(
        object : LinkedHashMap<String, RelayEntry>(128, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, RelayEntry>?): Boolean {
                val shouldRemove = size > MAX_RELAY_ENTRIES
                if (shouldRemove && eldest != null) {
                    relayKeyToId.remove(eldest.value, eldest.key)
                }
                return shouldRemove
            }
        },
    )

    private val workerPool = Executors.newCachedThreadPool()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val mainExecutor = Executor { command -> mainHandler.post(command) }

    @Volatile
    private var serverSocket: ServerSocket? = null

    @Volatile
    var port: Int = -1
        private set

    private val startLock = Any()

    fun ensureStarted(): Int {
        if (port > 0 && serverSocket?.isClosed == false) {
            return port
        }
        synchronized(startLock) {
            if (port > 0 && serverSocket?.isClosed == false) {
                return port
            }
            val socket = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
            serverSocket = socket
            port = socket.localPort
            VegaLog.i(TAG, "CommonProxyServer listening on 127.0.0.1:$port")
            Thread({
                while (!socket.isClosed) {
                    try {
                        val client = socket.accept()
                        workerPool.execute { handleClient(client) }
                    } catch (e: Exception) {
                        if (!socket.isClosed) {
                            VegaLog.w(TAG, "Accept error: ${e.message}")
                        }
                    }
                }
            }, "VegaCommonProxyAccept").apply {
                isDaemon = true
                start()
            }
            return port
        }
    }

    fun syncWebViewProxy() {
        mainHandler.post {
            try {
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                    return@post
                }
                val factory = DohOkHttpFactory.instance
                if (factory != null && factory.isDohOrProxyActive() && factory.webViewProxyEnabled) {
                    val proxyPort = ensureStarted()
                    val config = ProxyConfig.Builder()
                        .addProxyRule("127.0.0.1:$proxyPort")
                        .addBypassRule("localhost")
                        .addBypassRule("127.0.0.1")
                        .addBypassRule("[::1]")
                        .build()
                    ProxyController.getInstance().setProxyOverride(config, mainExecutor) {
                        VegaLog.d(TAG, "WebView proxy override active on 127.0.0.1:$proxyPort")
                    }
                } else {
                    ProxyController.getInstance().clearProxyOverride(mainExecutor) {
                        VegaLog.d(TAG, "WebView proxy override cleared")
                    }
                }
            } catch (e: Exception) {
                VegaLog.w(TAG, "Failed to sync WebView proxy override: ${e.message}")
            }
        }
    }

    fun registerRelay(url: String, headers: Map<String, String>? = null): String {
        val proxyPort = ensureStarted()
        val entry = RelayEntry(url, headers ?: emptyMap())
        val existingId = relayKeyToId[entry]
        val id = if (existingId != null && relayMap.containsKey(existingId)) {
            existingId
        } else {
            val newId = UUID.randomUUID().toString().replace("-", "").take(16)
            relayMap[newId] = entry
            relayKeyToId[entry] = newId
            newId
        }
        val safeName = extractSafeFileName(url)
        return "http://127.0.0.1:$proxyPort/relay/$id/$safeName"
    }

    private fun extractSafeFileName(url: String): String {
        return try {
            val path = URI(url).path ?: ""
            val raw = path.substringAfterLast('/').takeIf { it.isNotBlank() } ?: "stream"
            raw.replace(Regex("[^A-Za-z0-9._-]"), "_").take(64).ifBlank { "stream" }
        } catch (_: Exception) {
            "stream"
        }
    }

    private fun handleClient(client: Socket) {
        try {
            client.soTimeout = 30_000
            val input = BufferedInputStream(client.getInputStream())
            val output = BufferedOutputStream(client.getOutputStream())

            val requestLine = readLineCrlf(input) ?: return
            val parts = requestLine.split(' ', limit = 3)
            if (parts.size < 2) return

            val method = parts[0].uppercase()
            val target = parts[1]
            val headers = readHeaders(input)

            if (method == "CONNECT") {
                handleConnect(client, input, output, target)
                return
            }

            if (target.startsWith("/relay/")) {
                handleRelayRequest(method, target, headers, output)
                return
            }

            if (target.startsWith("http://", ignoreCase = true) ||
                target.startsWith("https://", ignoreCase = true)
            ) {
                handleHttpProxyRequest(method, target, headers, input, output)
                return
            }

            sendSimpleError(output, 400, "Bad Request")
        } catch (_: Exception) {
            // Client closed or timed out
        } finally {
            try {
                client.close()
            } catch (_: Exception) {}
        }
    }

    private fun parseAuthority(authority: String): Pair<String, Int> {
        val trimmed = authority.trim()
        if (trimmed.startsWith("[")) {
            val closeIdx = trimmed.indexOf(']')
            if (closeIdx > 0) {
                val host = trimmed.substring(1, closeIdx)
                val port = if (closeIdx + 1 < trimmed.length && trimmed[closeIdx + 1] == ':') {
                    trimmed.substring(closeIdx + 2).toIntOrNull() ?: 443
                } else {
                    443
                }
                return Pair(host, port)
            }
        }
        val colonIdx = trimmed.lastIndexOf(':')
        val host = if (colonIdx > 0) trimmed.substring(0, colonIdx) else trimmed
        val port = if (colonIdx > 0) trimmed.substring(colonIdx + 1).toIntOrNull() ?: 443 else 443
        return Pair(host, port)
    }

    private fun handleConnect(
        client: Socket,
        clientIn: InputStream,
        clientOut: OutputStream,
        authority: String,
    ) {
        val (host, targetPort) = parseAuthority(authority)

        var upstream: Socket? = null
        try {
            upstream = openUpstreamSocket(host, targetPort)
            upstream.soTimeout = 0
            client.soTimeout = 0

            clientOut.write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray(Charsets.US_ASCII))
            clientOut.flush()

            val upstreamIn = upstream.getInputStream()
            val upstreamOut = upstream.getOutputStream()

            val pumpUp = workerPool.submit {
                try {
                    pumpStreams(clientIn, upstreamOut)
                } catch (_: Exception) {}
                try { upstream.shutdownOutput() } catch (_: Exception) {}
            }
            try {
                pumpStreams(upstreamIn, clientOut)
            } catch (_: Exception) {}
            try { client.shutdownOutput() } catch (_: Exception) {}
            try { pumpUp.get(500, TimeUnit.MILLISECONDS) } catch (_: Exception) {}
        } catch (e: Exception) {
            VegaLog.w(TAG, "CONNECT $authority failed: ${e.message}")
            try {
                sendSimpleError(clientOut, 502, "Bad Gateway")
            } catch (_: Exception) {}
        } finally {
            try { upstream?.close() } catch (_: Exception) {}
        }
    }

    private fun openUpstreamSocket(host: String, port: Int): Socket {
        val factory = DohOkHttpFactory.instance
        val warpPort = factory?.warpProxyPort
        if (warpPort != null && warpPort > 0) {
            val socket = Socket()
            socket.connect(InetSocketAddress("127.0.0.1", warpPort), 15_000)
            socket.soTimeout = 15_000
            val out = socket.getOutputStream()
            val req = "CONNECT $host:$port HTTP/1.1\r\nHost: $host:$port\r\n\r\n"
            out.write(req.toByteArray(Charsets.US_ASCII))
            out.flush()
            val inp = BufferedInputStream(socket.getInputStream())
            val statusLine = readLineCrlf(inp) ?: throw IOException("Empty CONNECT response from WARP")
            if (!statusLine.contains(" 200")) {
                socket.close()
                throw IOException("WARP CONNECT failed: $statusLine")
            }
            // Drain remaining response headers
            readHeaders(inp)
            return socket
        }

        val addresses = factory?.resolveAddresses(host).orEmpty()
        val byeDpiPort = factory?.byeDpiProxyPort
        val useByeDpi = byeDpiPort != null && byeDpiPort > 0

        if (addresses.isNotEmpty()) {
            var lastError: Exception? = null
            for (addr in addresses) {
                val socket = if (useByeDpi) ByeDpiSocket() else Socket()
                try {
                    socket.connect(InetSocketAddress(addr, port), 10_000)
                    return socket
                } catch (e: Exception) {
                    lastError = e
                    try { socket.close() } catch (_: Exception) {}
                }
            }
            throw lastError ?: IOException("Unable to connect to $host:$port")
        }

        val socket = if (useByeDpi) ByeDpiSocket() else Socket()
        socket.connect(InetSocketAddress(host, port), 15_000)
        return socket
    }

    private fun handleRelayRequest(
        method: String,
        path: String,
        reqHeaders: Map<String, String>,
        output: OutputStream,
    ) {
        val withoutPrefix = path.removePrefix("/relay/")
        val id = withoutPrefix.substringBefore('/')
        val entry = relayMap[id]
        if (entry == null) {
            sendSimpleError(output, 404, "Relay Not Found")
            return
        }

        val client = getProxyOkHttpClient()
        val reqBuilder = Request.Builder().url(entry.url)
        for ((k, v) in entry.headers) {
            if (!k.equals("accept-encoding", ignoreCase = true) &&
                !k.equals("host", ignoreCase = true)
            ) {
                reqBuilder.header(k, v)
            }
        }
        reqHeaders["range"]?.let { reqBuilder.header("Range", it) }
        reqHeaders["if-range"]?.let { reqBuilder.header("If-Range", it) }
        if (method == "HEAD") {
            reqBuilder.head()
        } else {
            reqBuilder.get()
        }

        try {
            client.newCall(reqBuilder.build()).execute().use { resp ->
                val contentType = resp.header("Content-Type") ?: ""
                val isM3u8 = contentType.contains("mpegurl", ignoreCase = true) ||
                    entry.url.substringBefore('?').endsWith(".m3u8", ignoreCase = true) ||
                    entry.url.substringBefore('?').endsWith(".m3u", ignoreCase = true)

                if (isM3u8 && resp.isSuccessful && method != "HEAD") {
                    val rawBody = resp.body?.string() ?: ""
                    val baseUrl = resp.request.url
                    val rewritten = rewriteHlsPlaylist(rawBody, baseUrl, entry.headers).toByteArray(Charsets.UTF_8)
                    val headerBuilder = StringBuilder()
                    headerBuilder.append("HTTP/1.1 ${resp.code} ${resp.message.ifBlank { "OK" }}\r\n")
                    headerBuilder.append("Content-Type: ${if (contentType.isNotBlank()) contentType else "application/vnd.apple.mpegurl"}\r\n")
                    headerBuilder.append("Content-Length: ${rewritten.size}\r\n")
                    headerBuilder.append("Connection: close\r\n\r\n")
                    output.write(headerBuilder.toString().toByteArray(Charsets.US_ASCII))
                    output.write(rewritten)
                    output.flush()
                    return
                }

                val headerBuilder = StringBuilder()
                headerBuilder.append("HTTP/1.1 ${resp.code} ${resp.message.ifBlank { "OK" }}\r\n")
                for (name in listOf("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified")) {
                    resp.header(name)?.let { value ->
                        headerBuilder.append("$name: $value\r\n")
                    }
                }
                headerBuilder.append("Connection: close\r\n\r\n")
                output.write(headerBuilder.toString().toByteArray(Charsets.US_ASCII))

                if (method != "HEAD") {
                    resp.body?.byteStream()?.use { bodyStream ->
                        pumpStreams(bodyStream, output)
                    }
                }
                output.flush()
            }
        } catch (e: Exception) {
            VegaLog.w(TAG, "Relay failed for ${entry.url}: ${e.message}")
            try { sendSimpleError(output, 502, "Bad Gateway") } catch (_: Exception) {}
        }
    }

    private fun rewriteHlsPlaylist(
        playlist: String,
        baseUrl: okhttp3.HttpUrl,
        headers: Map<String, String>,
    ): String {
        return playlist.lines().joinToString("\n") { line ->
            val trimmed = line.trim()
            when {
                trimmed.isEmpty() -> line
                trimmed.startsWith("#") -> {
                    HLS_URI_ATTR_REGEX.replace(line) { match ->
                        val rawUri = match.groupValues[1]
                        val resolved = baseUrl.resolve(rawUri)?.toString() ?: rawUri
                        val relayed = registerRelay(resolved, headers)
                        """URI="$relayed""""
                    }
                }
                else -> {
                    val resolved = baseUrl.resolve(trimmed)?.toString() ?: trimmed
                    registerRelay(resolved, headers)
                }
            }
        }
    }

    private fun handleHttpProxyRequest(
        method: String,
        url: String,
        reqHeaders: Map<String, String>,
        input: InputStream,
        output: OutputStream,
    ) {
        val contentLength = reqHeaders["content-length"]?.toIntOrNull() ?: 0
        val bodyBytes = if (contentLength > 0) readExactBytes(input, contentLength) else null

        val client = getProxyOkHttpClient()
        val reqBuilder = Request.Builder().url(url)
        for ((k, v) in reqHeaders) {
            if (k != "proxy-connection" &&
                k != "proxy-authorization" &&
                k != "connection" &&
                k != "keep-alive" &&
                k != "te" &&
                k != "trailer" &&
                k != "upgrade" &&
                k != "host"
            ) {
                reqBuilder.header(k, v)
            }
        }
        val mediaType = reqHeaders["content-type"]?.toMediaTypeOrNull()
        val reqBody = when {
            bodyBytes != null -> bodyBytes.toRequestBody(mediaType)
            method == "POST" || method == "PUT" || method == "PATCH" -> "".toRequestBody(mediaType)
            else -> null
        }
        reqBuilder.method(method, reqBody)

        try {
            client.newCall(reqBuilder.build()).execute().use { resp ->
                val headerBuilder = StringBuilder()
                headerBuilder.append("HTTP/1.1 ${resp.code} ${resp.message.ifBlank { "OK" }}\r\n")
                for (i in 0 until resp.headers.size) {
                    val name = resp.headers.name(i)
                    if (!name.equals("Transfer-Encoding", ignoreCase = true) &&
                        !name.equals("Connection", ignoreCase = true) &&
                        !name.equals("Proxy-Connection", ignoreCase = true) &&
                        !name.equals("Keep-Alive", ignoreCase = true)
                    ) {
                        headerBuilder.append("$name: ${resp.headers.value(i)}\r\n")
                    }
                }
                headerBuilder.append("Connection: close\r\n\r\n")
                output.write(headerBuilder.toString().toByteArray(Charsets.US_ASCII))
                if (method != "HEAD") {
                    resp.body?.byteStream()?.use { bodyStream ->
                        pumpStreams(bodyStream, output)
                    }
                }
                output.flush()
            }
        } catch (e: Exception) {
            VegaLog.w(TAG, "HTTP proxy failed for $url: ${e.message}")
            try { sendSimpleError(output, 502, "Bad Gateway") } catch (_: Exception) {}
        }
    }

    private fun getProxyOkHttpClient(): OkHttpClient {
        return OkHttpClientProvider.getOkHttpClient().newBuilder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
    }

    private fun pumpStreams(input: InputStream, output: OutputStream) {
        val buf = ByteArray(16 * 1024)
        while (true) {
            val count = input.read(buf)
            if (count <= 0) break
            output.write(buf, 0, count)
            output.flush()
        }
    }

    private fun readLineCrlf(input: InputStream): String? {
        val out = ByteArrayOutputStream()
        var prev = -1
        while (true) {
            val b = input.read()
            if (b < 0) {
                return if (out.size() == 0) null else out.toString("US-ASCII")
            }
            if (b == '\n'.code) {
                val bytes = out.toByteArray()
                val len = if (prev == '\r'.code && bytes.isNotEmpty()) bytes.size - 1 else bytes.size
                return String(bytes, 0, len, Charsets.US_ASCII)
            }
            if (out.size() >= MAX_HEADER_LINE_BYTES) {
                throw IOException("HTTP header line exceeds $MAX_HEADER_LINE_BYTES bytes")
            }
            out.write(b)
            prev = b
        }
    }

    private fun readHeaders(input: InputStream): Map<String, String> {
        val map = LinkedHashMap<String, String>()
        var count = 0
        while (count < MAX_HEADERS) {
            val line = readLineCrlf(input) ?: break
            if (line.isEmpty()) break
            val idx = line.indexOf(':')
            if (idx > 0) {
                val key = line.substring(0, idx).trim().lowercase()
                val value = line.substring(idx + 1).trim()
                map[key] = value
                count++
            }
        }
        return map
    }

    private fun readExactBytes(input: InputStream, length: Int): ByteArray {
        val buf = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val read = input.read(buf, offset, length - offset)
            if (read < 0) throw EOFException("Unexpected EOF reading request body")
            offset += read
        }
        return buf
    }

    private fun sendSimpleError(output: OutputStream, code: Int, message: String) {
        val resp = "HTTP/1.1 $code $message\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        output.write(resp.toByteArray(Charsets.US_ASCII))
        output.flush()
    }
}
