package com.vega

import okio.buffer
import okio.sink

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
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
import java.net.UnknownHostException
import java.util.Collections
import java.util.UUID
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

object CommonProxyServer {
    private const val TAG = "CommonProxyServer"
    private const val MAX_RELAY_ENTRIES = 8192
    private const val MAX_REQUEST_BODY_BYTES = 16 * 1024 * 1024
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
    private var appContext: Context? = null

    @Volatile
    private var hasActiveRelay: Boolean = false

    // CONNECT and absolute-URL requests carry no token, so any app on the device could use
    // them. Accept them only while Vega has the WebView proxy override in place.
    @Volatile
    private var webViewProxyActive: Boolean = false

    @Volatile
    private var cachedBaseClient: OkHttpClient? = null

    @Volatile
    private var cachedProxyClient: OkHttpClient? = null

    @Volatile
    private var cachedProxyClientForRelay: OkHttpClient? = null

    @Volatile
    private var cachedRelayClient: OkHttpClient? = null

    @Volatile
    private var serverSocket: ServerSocket? = null

    @Volatile
    var port: Int = -1
        private set

    private val startLock = Any()

    fun init(context: Context) {
        if (appContext == null) {
            appContext = context.applicationContext
        }
    }

    fun executeBackground(task: Runnable) {
        workerPool.execute(task)
    }

    fun syncForegroundService() {
        val ctx = appContext ?: return
        val factory = DohOkHttpFactory.instance
        val shouldRun = factory != null &&
            factory.isDohOrProxyActive() &&
            factory.externalPlayerProxyEnabled
        if (!shouldRun) {
            CommonProxyService.stop(ctx)
        } else {
            CommonProxyService.syncConfigIfRunning(ctx)
        }
    }

    fun onForegroundServiceStoppedByUser() {
        hasActiveRelay = false
    }

    fun stopServer() {
        synchronized(startLock) {
            hasActiveRelay = false
            webViewProxyActive = false
            port = -1
            try {
                serverSocket?.close()
            } catch (_: Exception) {}
            serverSocket = null
        }
    }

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
        syncForegroundService()
        mainHandler.post {
            try {
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                    return@post
                }
                val factory = DohOkHttpFactory.instance
                if (factory != null && factory.isDohOrProxyActive() && factory.webViewProxyEnabled) {
                    val proxyPort = ensureStarted()
                    webViewProxyActive = true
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
                    webViewProxyActive = false
                    ProxyController.getInstance().clearProxyOverride(mainExecutor) {
                        VegaLog.d(TAG, "WebView proxy override cleared")
                    }
                }
            } catch (e: Exception) {
                webViewProxyActive = false
                VegaLog.w(TAG, "Failed to sync WebView proxy override: ${e.message}")
            }
        }
    }

    fun isBlockedAddress(addr: InetAddress): Boolean {
        if (addr.isLoopbackAddress ||
            addr.isAnyLocalAddress ||
            addr.isLinkLocalAddress ||
            addr.isSiteLocalAddress ||
            addr.isMulticastAddress
        ) {
            return true
        }
        val raw = addr.address
        if (raw.size == 4) {
            val b0 = raw[0].toInt() and 0xFF
            val b1 = raw[1].toInt() and 0xFF
            // 0.0.0.0/8, 100.64.0.0/10 (CGNAT), 192.0.0.0/24, 198.18.0.0/15, 224.0.0.0/3
            if (b0 == 0) return true
            if (b0 == 100 && b1 in 64..127) return true
            if (b0 == 192 && b1 == 0 && (raw[2].toInt() and 0xFF) == 0) return true
            if (b0 == 198 && (b1 == 18 || b1 == 19)) return true
            if (b0 >= 224) return true
        } else if (raw.size == 16) {
            // fc00::/7 (IPv6 Unique Local Address)
            if ((raw[0].toInt() and 0xFE) == 0xFC) return true
        }
        return false
    }

    fun isLocalOrPrivateHostname(rawHost: String): Boolean {
        var host = rawHost.trim().lowercase()
        if (host.startsWith("[") && host.endsWith("]") && host.length > 2) {
            host = host.substring(1, host.length - 1)
        }
        val zoneIdx = host.indexOf('%')
        if (zoneIdx >= 0) {
            host = host.substring(0, zoneIdx)
        }
        if (host.isEmpty()) return true
        if (host == "localhost" ||
            host.endsWith(".localhost") ||
            host.endsWith(".local") ||
            host.endsWith(".lan") ||
            host.endsWith(".home") ||
            host.endsWith(".internal") ||
            host.endsWith(".intranet") ||
            host.endsWith(".arpa")
        ) {
            return true
        }
        val isIpLiteral = host.contains(':') || host.all { it.isDigit() || it == '.' }
        if (!host.contains('.') && !isIpLiteral) {
            // Single-label local hostname
            return true
        }
        if (isIpLiteral) {
            return try {
                isBlockedAddress(InetAddress.getByName(host))
            } catch (_: Exception) {
                true
            }
        }
        return false
    }

    fun isLocalOrPrivateUrl(rawUrl: String): Boolean {
        val host = rawUrl.toHttpUrlOrNull()?.host ?: try {
            URI(rawUrl).host
        } catch (_: Exception) {
            null
        }
        return host == null || isLocalOrPrivateHostname(host)
    }

    fun registerRelayInCurrentProcess(url: String, headers: Map<String, String>? = null): String {
        if (isLocalOrPrivateUrl(url)) {
            throw IllegalArgumentException("Blocked private or local relay URL")
        }
        val proxyPort = ensureStarted()
        val entry = RelayEntry(url, headers ?: emptyMap())
        val id = synchronized(relayMap) {
            val existingId = relayKeyToId[entry]
            if (existingId != null && relayMap[existingId] != null) {
                existingId
            } else {
                val newId = UUID.randomUUID().toString().replace("-", "").take(16)
                relayMap[newId] = entry
                relayKeyToId[entry] = newId
                newId
            }
        }
        hasActiveRelay = true
        val safeName = extractSafeFileName(url)
        return "http://127.0.0.1:$proxyPort/relay/$id/$safeName"
    }

    fun registerRelay(url: String, headers: Map<String, String>? = null): String {
        val wasActive = hasActiveRelay
        val relayedUrl = registerRelayInCurrentProcess(url, headers)
        if (!wasActive || !CommonProxyService.isRunning) {
            appContext?.let { ctx ->
                val factory = DohOkHttpFactory.instance
                if (factory != null && factory.isDohOrProxyActive() && factory.externalPlayerProxyEnabled) {
                    CommonProxyService.start(ctx)
                }
            }
        }
        return relayedUrl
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
            client.tcpNoDelay = true
            client.soTimeout = 30_000
            val input = BufferedInputStream(client.getInputStream())
            val output = BufferedOutputStream(client.getOutputStream())

            val requestLine = readLineCrlf(input) ?: return
            val parts = requestLine.split(' ', limit = 3)
            if (parts.size < 2) return

            val method = parts[0].uppercase()
            val target = parts[1]
            val headers = readHeaders(input)

            val isProxyRequest = method == "CONNECT" ||
                target.startsWith("http://", ignoreCase = true) ||
                target.startsWith("https://", ignoreCase = true)
            if (isProxyRequest && !webViewProxyActive) {
                sendSimpleError(output, 403, "Forbidden")
                return
            }

            if (method == "CONNECT") {
                handleConnect(client, input, output, target)
                return
            }

            if (target.startsWith("/relay/")) {
                val sink = client.sink()
                sink.timeout().timeout(5, TimeUnit.MINUTES)
                sink.buffer().use { relay ->
                    handleRelayRequest(method, target, headers, relay.outputStream())
                }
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
        if (isLocalOrPrivateHostname(host)) {
            VegaLog.w(TAG, "Blocked CONNECT to local/private host: $authority")
            try { sendSimpleError(clientOut, 403, "Forbidden") } catch (_: Exception) {}
            return
        }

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
        if (isLocalOrPrivateHostname(host)) {
            throw IOException("Blocked local or private destination: $host")
        }
        val factory = DohOkHttpFactory.instance
        val warpPort = factory?.warpProxyPort
        if (warpPort != null && warpPort > 0) {
            return connectSocks5(Socket(), "127.0.0.1", warpPort, host, port, 15_000)
        }

        val rawAddresses = factory?.resolveAddresses(host)
            ?: InetAddress.getAllByName(host).toList()
        val addresses = rawAddresses.filterNot { isBlockedAddress(it) }
        if (addresses.isEmpty()) {
            throw IOException("Blocked private/loopback address for $host")
        }
        val byeDpiPort = factory?.byeDpiProxyPort
        val useByeDpi = byeDpiPort != null && byeDpiPort > 0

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
        if (isLocalOrPrivateUrl(entry.url)) {
            sendSimpleError(output, 403, "Forbidden")
            return
        }

        val client = getRelayOkHttpClient()
        val reqBuilder = Request.Builder().url(entry.url)
        for ((k, v) in entry.headers) {
            if (!k.equals("accept-encoding", ignoreCase = true) &&
                !k.equals("host", ignoreCase = true)
            ) {
                reqBuilder.header(k, v)
            }
        }
        reqHeaders["range"]?.let {
            reqBuilder.header("Range", it)
            // Keep upstream byte lengths intact for range requests instead of transparent gzip.
            reqBuilder.header("Accept-Encoding", "identity")
        }
        reqHeaders["if-range"]?.let { reqBuilder.header("If-Range", it) }
        if (method == "HEAD") {
            reqBuilder.head()
        } else {
            reqBuilder.get()
        }

        var headersSent = false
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
                    headersSent = true
                    output.write(headerBuilder.toString().toByteArray(Charsets.US_ASCII))
                    output.write(rewritten)
                    output.flush()
                    return
                }

                writeProxyResponse(
                    output,
                    method,
                    resp,
                    listOf("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"),
                ) {
                    headersSent = true
                }
            }
        } catch (e: Exception) {
            VegaLog.w(TAG, "Relay failed for ${entry.url}: ${e.message}")
            if (!headersSent) {
                try { sendSimpleError(output, 502, "Bad Gateway") } catch (_: Exception) {}
            }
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
                        if (isLocalOrPrivateUrl(resolved)) {
                            """URI="$rawUri""""
                        } else {
                            val relayed = registerRelayInCurrentProcess(resolved, headers)
                            """URI="$relayed""""
                        }
                    }
                }
                else -> {
                    val resolved = baseUrl.resolve(trimmed)?.toString() ?: trimmed
                    if (isLocalOrPrivateUrl(resolved)) line else registerRelayInCurrentProcess(resolved, headers)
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
        if (isLocalOrPrivateUrl(url)) {
            VegaLog.w(TAG, "Blocked HTTP proxy request to local/private URL: $url")
            sendSimpleError(output, 403, "Forbidden")
            return
        }
        val chunked = reqHeaders["transfer-encoding"]?.contains("chunked", ignoreCase = true) == true
        val contentLength = reqHeaders["content-length"]?.toIntOrNull() ?: 0
        if (!chunked && contentLength > MAX_REQUEST_BODY_BYTES) {
            sendSimpleError(output, 413, "Payload Too Large")
            return
        }
        val bodyBytes = when {
            chunked -> readChunkedBody(input)
            contentLength > 0 -> readExactBytes(input, contentLength)
            else -> null
        }

        val client = getProxyOkHttpClient()
        val reqBuilder = Request.Builder().url(url)
        for ((k, v) in reqHeaders) {
            if (k != "proxy-connection" &&
                k != "proxy-authorization" &&
                k != "connection" &&
                k != "keep-alive" &&
                k != "te" &&
                k != "trailer" &&
                k != "transfer-encoding" &&
                k != "content-length" &&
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
                writeProxyResponse(output, method, resp, null)
            }
        } catch (e: Exception) {
            VegaLog.w(TAG, "HTTP proxy failed for $url: ${e.message}")
            try { sendSimpleError(output, 502, "Bad Gateway") } catch (_: Exception) {}
        }
    }

    private fun writeProxyResponse(
        output: OutputStream,
        method: String,
        resp: okhttp3.Response,
        allowList: List<String>?,
        onHeadersWritten: (() -> Unit)? = null,
    ) {
        val headerBuilder = StringBuilder()
        val reason = resp.message.ifBlank {
            if (resp.code == 206) "Partial Content" else "OK"
        }
        headerBuilder.append("HTTP/1.1 ${resp.code} $reason\r\n")
        if (allowList != null) {
            for (name in allowList) {
                resp.header(name)?.let { value ->
                    headerBuilder.append("$name: $value\r\n")
                }
            }
        } else {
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
        }
        headerBuilder.append("Connection: close\r\n\r\n")
        onHeadersWritten?.invoke()
        output.write(headerBuilder.toString().toByteArray(Charsets.US_ASCII))
        if (method != "HEAD") {
            resp.body?.byteStream()?.use { bodyStream ->
                pumpStreams(bodyStream, output)
            }
        }
        output.flush()
    }

    private fun getProxyOkHttpClient(): OkHttpClient {
        val base = OkHttpClientProvider.getOkHttpClient()
        val cached = cachedProxyClient
        if (cached != null && cachedBaseClient === base) {
            return cached
        }
        synchronized(this) {
            val baseNow = OkHttpClientProvider.getOkHttpClient()
            val existing = cachedProxyClient
            if (existing != null && cachedBaseClient === baseNow) {
                return existing
            }
            val built = baseNow.newBuilder()
                .dns(object : Dns {
                    override fun lookup(hostname: String): List<InetAddress> {
                        if (isLocalOrPrivateHostname(hostname)) {
                            throw UnknownHostException("Blocked local or private host: $hostname")
                        }
                        val resolved = DohOkHttpFactory.instance?.resolveAddresses(hostname)
                            ?: Dns.SYSTEM.lookup(hostname)
                        val filtered = resolved.filterNot { isBlockedAddress(it) }
                        if (filtered.isEmpty()) {
                            throw UnknownHostException("Blocked private/loopback address for $hostname")
                        }
                        return filtered
                    }
                })
                .addInterceptor { chain ->
                    val req = chain.request()
                    if (isLocalOrPrivateUrl(req.url.toString())) {
                        throw IOException("Blocked redirect or request to local/private URL: ${req.url}")
                    }
                    chain.proceed(req)
                }
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .build()
            cachedBaseClient = baseNow
            cachedProxyClient = built
            return built
        }
    }

    private fun getRelayOkHttpClient(): OkHttpClient {
        val base = getProxyOkHttpClient()
        val cached = cachedRelayClient
        if (cached != null && cachedProxyClientForRelay === base) {
            return cached
        }
        synchronized(this) {
            val baseNow = getProxyOkHttpClient()
            val existing = cachedRelayClient
            if (existing != null && cachedProxyClientForRelay === baseNow) {
                return existing
            }
            // Bound stalled reads while allowing long, continuously active streams.
            val built = baseNow.newBuilder()
                .readTimeout(2, TimeUnit.MINUTES)
                .callTimeout(0, TimeUnit.MILLISECONDS)
                .build()
            cachedProxyClientForRelay = baseNow
            cachedRelayClient = built
            return built
        }
    }

    private fun pumpStreams(input: InputStream, output: OutputStream) {
        val buf = ByteArray(32 * 1024)
        while (true) {
            val count = input.read(buf)
            if (count <= 0) break
            output.write(buf, 0, count)
            if (input.available() == 0) {
                output.flush()
            }
        }
        output.flush()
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

    private fun readChunkedBody(input: InputStream): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        while (true) {
            val sizeLine = readLineCrlf(input) ?: throw EOFException("Unexpected EOF reading chunk size")
            val size = sizeLine.substringBefore(';').trim().toIntOrNull(16)
                ?: throw IOException("Invalid chunk size: $sizeLine")
            if (size == 0) {
                // Skip optional trailers up to the blank line that ends the body.
                while (true) {
                    val trailer = readLineCrlf(input) ?: break
                    if (trailer.isEmpty()) break
                }
                break
            }
            if (size < 0 || out.size() + size > MAX_REQUEST_BODY_BYTES) {
                throw IOException("Chunked request body too large")
            }
            out.write(readExactBytes(input, size))
            readLineCrlf(input)
        }
        return out.toByteArray()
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
