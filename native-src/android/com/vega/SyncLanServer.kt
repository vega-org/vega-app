package com.vega

import android.content.Context
import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.URLEncoder
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket

data class LanServerResponse(
    val status: Int,
    val headers: Map<String, String>,
    val bodyText: String,
)

data class LanServerInfo(
    val running: Boolean,
    val port: Int,
    val tlsFingerprint: String,
    val endpoints: List<String>,
)

/**
 * Embedded pinned-TLS 1.2/1.3 HTTPS server for hubless phone-to-phone Wi-Fi sync.
 * Verifies private-LAN client IP before the TLS handshake, streams binary media
 * chunks off the JS bridge, and delegates pairing/metadata JSON RPCs to JS.
 */
class SyncLanServer(
    private val context: Context,
    private val onJsRequest: (requestId: String, method: String, path: String, bodyText: String) -> Unit,
) {
    private data class NativeSession(
        val sessionId: String,
        val peerDeviceId: String,
        val keyBytes: ByteArray,
        var lastSeq: Long = 0L,
    )

    private data class AuthorizedFile(
        val filePath: String,
        val expectedDigestSha256: String,
        val totalBytes: Long,
    )

    private data class PendingResponse(
        val latch: CountDownLatch = CountDownLatch(1),
        @Volatile var response: LanServerResponse? = null,
    )

    private data class TlsIdentity(
        val cert: X509Certificate,
        val privateKey: PrivateKey,
        val fingerprintSha256: String,
    )

    private val running = AtomicBoolean(false)
    private val acceptExecutor = Executors.newSingleThreadExecutor()
    private val clientExecutor = Executors.newCachedThreadPool()
    private val pendingResponses = ConcurrentHashMap<String, PendingResponse>()
    private val nativeSessions = ConcurrentHashMap<String, NativeSession>()
    private val authorizedFiles = ConcurrentHashMap<String, AuthorizedFile>()
    private val secureRandom = SecureRandom()

    @Volatile
    private var serverSocket: ServerSocket? = null
    @Volatile
    private var sslContext: SSLContext? = null
    @Volatile
    private var boundPort: Int = 0
    @Volatile
    private var certFingerprint: String = ""

    companion object {
        const val DEFAULT_PORT = 47832
        private const val TLS_DIR = "vega-sync-tls"
        private const val KEY_FILE = "server-pkcs8.der"
        private const val CERT_FILE = "server-cert.der"
        private const val MAX_HEADER_BYTES = 16 * 1024
        private const val MAX_JSON_BODY_BYTES = 1024 * 1024
        private const val MAX_CHUNK_BYTES = 4 * 1024 * 1024
        private const val GCM_IV_LEN = 12
        private const val GCM_TAG_BITS = 128
        private const val GCM_TAG_BYTES = 16
        private const val JS_TIMEOUT_MS = 25_000L
        private const val HANDSHAKE_TIMEOUT_MS = 10_000
        private val OID_CN = byteArrayOf(0x55, 0x04, 0x03)
        private val OID_ECDSA_SHA256 = byteArrayOf(0x2a, 0x86.toByte(), 0x48, 0xce.toByte(), 0x3d, 0x04, 0x03, 0x02)
        private val OID_BASIC_CONSTRAINTS = byteArrayOf(0x55, 0x1d, 0x13)
        private val OID_KEY_USAGE = byteArrayOf(0x55, 0x1d, 0x0f)
        private val OID_EXT_KEY_USAGE = byteArrayOf(0x55, 0x1d, 0x25)
        private val OID_SERVER_AUTH = byteArrayOf(0x2b, 0x06, 0x01, 0x05, 0x05, 0x07, 0x03, 0x01)
        private val OID_SAN = byteArrayOf(0x55, 0x1d, 0x11)
        private val HEX_64 = Regex("^[0-9a-f]{64}$")
    }

    @Synchronized
    fun start(preferredPort: Int = DEFAULT_PORT): LanServerInfo {
        if (running.get() && serverSocket?.isClosed == false) {
            return currentInfo()
        }
        val identity = loadOrCreateIdentity()
        val ctx = buildSslContext(identity)
        val socket = try {
            ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress("0.0.0.0", preferredPort))
            }
        } catch (_: IOException) {
            ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress("0.0.0.0", 0))
            }
        }
        sslContext = ctx
        serverSocket = socket
        boundPort = socket.localPort
        certFingerprint = identity.fingerprintSha256
        running.set(true)
        acceptExecutor.execute { acceptLoop(socket, ctx) }
        return currentInfo()
    }

    @Synchronized
    fun stop() {
        running.set(false)
        runCatching { serverSocket?.close() }
        serverSocket = null
        boundPort = 0
        for ((_, pending) in pendingResponses) {
            pending.latch.countDown()
        }
        pendingResponses.clear()
        for ((_, sess) in nativeSessions) {
            sess.keyBytes.fill(0)
        }
        nativeSessions.clear()
        authorizedFiles.clear()
    }

    fun currentInfo(): LanServerInfo {
        val active = running.get() && serverSocket?.isClosed == false && boundPort > 0
        val endpoints = if (active) listLocalLanEndpoints(boundPort) else emptyList()
        return LanServerInfo(
            running = active,
            port = boundPort,
            tlsFingerprint = certFingerprint,
            endpoints = endpoints,
        )
    }

    fun completeJsRequest(requestId: String, status: Int, headers: Map<String, String>, bodyText: String) {
        val pending = pendingResponses.remove(requestId) ?: return
        pending.response = LanServerResponse(status, headers, bodyText)
        pending.latch.countDown()
    }

    fun registerSession(sessionId: String, sessionKeyHex: String, peerDeviceId: String) {
        val keyBytes = hexToBytes(sessionKeyHex)
        if (keyBytes.size != 32) return
        nativeSessions[sessionId] = NativeSession(sessionId, peerDeviceId, keyBytes, 0L)
    }

    fun unregisterSession(sessionId: String) {
        nativeSessions.remove(sessionId)?.keyBytes?.fill(0)
        val prefix = "$sessionId|"
        authorizedFiles.keys.removeIf { it.startsWith(prefix) }
    }

    fun authorizeFile(
        sessionId: String,
        mediaKey: String,
        filePath: String,
        expectedDigestSha256: String,
        totalBytes: Long,
    ) {
        val digest = expectedDigestSha256.trim().lowercase()
        if (!HEX_64.matches(digest) || totalBytes < 0L || filePath.isBlank()) return
        authorizedFiles["$sessionId|$mediaKey"] = AuthorizedFile(filePath, digest, totalBytes)
    }

    fun shutdown() {
        stop()
        acceptExecutor.shutdownNow()
        clientExecutor.shutdownNow()
    }

    private fun acceptLoop(listener: ServerSocket, ctx: SSLContext) {
        while (running.get() && !listener.isClosed) {
            val rawSocket = try {
                listener.accept()
            } catch (_: IOException) {
                if (!running.get()) break
                continue
            }
            if (!isPrivateLanAddress(rawSocket.inetAddress)) {
                runCatching { rawSocket.close() }
                continue
            }
            clientExecutor.execute { handleConnection(rawSocket, ctx) }
        }
    }

    private fun handleConnection(rawSocket: java.net.Socket, ctx: SSLContext) {
        var tlsSocket: SSLSocket? = null
        try {
            rawSocket.soTimeout = HANDSHAKE_TIMEOUT_MS
            tlsSocket = ctx.socketFactory.createSocket(
                rawSocket,
                rawSocket.inetAddress.hostAddress,
                rawSocket.port,
                true,
            ) as SSLSocket
            tlsSocket.useClientMode = false
            val supported = tlsSocket.supportedProtocols.toSet()
            val desired = listOf("TLSv1.3", "TLSv1.2").filter { it in supported }.toTypedArray()
            if (desired.isNotEmpty()) {
                tlsSocket.enabledProtocols = desired
            }
            tlsSocket.startHandshake()
            tlsSocket.soTimeout = 30_000

            val input = BufferedInputStream(tlsSocket.inputStream)
            val output = tlsSocket.outputStream
            val req = readHttpRequest(input) ?: run {
                writeJson(output, 400, "{\"code\":\"bad_request\",\"error\":\"Malformed HTTP request\"}")
                return
            }
            if (req.method == "POST" && req.path == "/vega-sync/v2/files/download-chunk") {
                handleBinaryDownloadChunk(output, req.bodyText)
                return
            }
            if (!req.path.startsWith("/vega-sync/v2/")) {
                writeJson(output, 404, "{\"code\":\"not_found\",\"error\":\"Unknown route\"}")
                return
            }
            val requestId = UUID.randomUUID().toString()
            val pending = PendingResponse()
            pendingResponses[requestId] = pending
            try {
                onJsRequest(requestId, req.method, req.path, req.bodyText)
                val completed = pending.latch.await(JS_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                val resp = pending.response
                if (!completed || resp == null) {
                    writeJson(output, 504, "{\"code\":\"timeout\",\"error\":\"Sync host timed out\"}")
                } else {
                    writeResponse(
                        output,
                        resp.status,
                        resp.headers["content-type"] ?: "application/json",
                        resp.bodyText.toByteArray(Charsets.UTF_8),
                    )
                }
            } finally {
                pendingResponses.remove(requestId)
            }
        } catch (_: Exception) {
            // Peer closed or handshake failed; ignore quietly.
        } finally {
            runCatching { tlsSocket?.close() }
            runCatching { rawSocket.close() }
        }
    }

    private fun handleBinaryDownloadChunk(output: OutputStream, bodyText: String) {
        try {
            val outer = JSONObject(bodyText)
            val sessionId = outer.optString("sessionId")
            val seq = outer.optLong("seq", -1L)
            val envObj = outer.optJSONObject("envelope")
            if (sessionId.isBlank() || seq <= 0L || envObj == null) {
                writeJson(output, 400, "{\"code\":\"bad_request\",\"error\":\"Missing chunk fields\"}")
                return
            }
            val session = nativeSessions[sessionId]
            if (session == null) {
                writeJson(output, 401, "{\"code\":\"invalid_session\",\"error\":\"Unknown session\"}")
                return
            }
            synchronized(session) {
                if (seq <= session.lastSeq) {
                    writeJson(output, 401, "{\"code\":\"replayed_seq\",\"error\":\"Replayed sequence\"}")
                    return
                }
                val iv = Base64.decode(envObj.getString("iv"), Base64.DEFAULT)
                val ct = Base64.decode(envObj.getString("ciphertext"), Base64.DEFAULT)
                val reqAad = "rpc:c2s:$sessionId:$seq".toByteArray(Charsets.UTF_8)
                val reqPlain = aesGcmDecrypt(session.keyBytes, iv, reqAad, ct)
                val inner = JSONObject(String(reqPlain, Charsets.UTF_8))
                session.lastSeq = seq
                val mediaKey = inner.optString("mediaKey")
                val expectedDigest = inner.optString("expectedDigestSha256").trim().lowercase()
                val offset = inner.optLong("offset", -1L)
                val length = inner.optInt("length", -1)
                if (mediaKey.isBlank() || offset < 0L || length <= 0 || length > MAX_CHUNK_BYTES) {
                    writeJson(output, 400, "{\"code\":\"bad_request\",\"error\":\"Invalid chunk range\"}")
                    return
                }
                val auth = authorizedFiles["$sessionId|$mediaKey"]
                if (auth == null || (expectedDigest.isNotEmpty() && auth.expectedDigestSha256 != expectedDigest)) {
                    writeJson(output, 403, "{\"code\":\"file_forbidden\",\"error\":\"File not authorized\"}")
                    return
                }
                if (offset + length.toLong() > auth.totalBytes) {
                    writeJson(output, 416, "{\"code\":\"range_error\",\"error\":\"Chunk exceeds file size\"}")
                    return
                }
                val plaintext = readBytesFromPathOrUri(auth.filePath, offset, length)
                val chunkSha = sha256Hex(plaintext)
                val fileAad = "file:s2c:$sessionId:$seq:$mediaKey:$offset:$length:$chunkSha".toByteArray(Charsets.UTF_8)
                val frame = aesGcmSealFrame(session.keyBytes, fileAad, plaintext)
                plaintext.fill(0)
                val encodedMediaKey = URLEncoder.encode(mediaKey, "UTF-8").replace("+", "%20")
                val headers = StringBuilder()
                    .append("HTTP/1.1 200 OK\r\n")
                    .append("Content-Type: application/octet-stream\r\n")
                    .append("Content-Length: ").append(frame.size).append("\r\n")
                    .append("Connection: close\r\n")
                    .append("x-vega-session-id: ").append(sessionId).append("\r\n")
                    .append("x-vega-seq: ").append(seq).append("\r\n")
                    .append("x-vega-offset: ").append(offset).append("\r\n")
                    .append("x-vega-length: ").append(length).append("\r\n")
                    .append("x-vega-chunk-sha256: ").append(chunkSha).append("\r\n")
                    .append("x-vega-media-key: ").append(encodedMediaKey).append("\r\n")
                    .append("\r\n")
                    .toString()
                output.write(headers.toByteArray(Charsets.US_ASCII))
                output.write(frame)
                output.flush()
            }
        } catch (err: Exception) {
            writeJson(output, 500, "{\"code\":\"chunk_error\",\"error\":\"Failed to stream chunk\"}")
        }
    }

    private fun readBytesFromPathOrUri(pathOrUri: String, offset: Long, length: Int): ByteArray {
        val out = ByteArray(length)
        if (pathOrUri.startsWith("content://")) {
            val uri = Uri.parse(pathOrUri)
            context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                FileInputStream(pfd.fileDescriptor).channel.use { ch ->
                    val buf = java.nio.ByteBuffer.wrap(out)
                    var pos = offset
                    while (buf.hasRemaining()) {
                        val n = ch.read(buf, pos)
                        if (n <= 0) throw EOFException("Unexpected EOF reading SAF chunk")
                        pos += n
                    }
                }
            } ?: throw IOException("Unable to open SAF file descriptor")
            return out
        }
        val path = if (pathOrUri.startsWith("file://")) Uri.parse(pathOrUri).path ?: pathOrUri else pathOrUri
        RandomAccessFile(File(path), "r").use { raf ->
            raf.seek(offset)
            raf.readFully(out)
        }
        return out
    }

    private data class ParsedHttpReq(val method: String, val path: String, val bodyText: String)

    private fun readHttpRequest(input: BufferedInputStream): ParsedHttpReq? {
        val headerBytes = ByteArrayOutputStream()
        var state = 0
        while (headerBytes.size() < MAX_HEADER_BYTES) {
            val b = input.read()
            if (b < 0) return null
            headerBytes.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> 4
                b == '\r'.code -> 1
                else -> 0
            }
            if (state == 4) break
        }
        if (state != 4) return null
        val lines = String(headerBytes.toByteArray(), Charsets.US_ASCII).split("\r\n")
        if (lines.isEmpty()) return null
        val parts = lines[0].split(" ")
        if (parts.size < 2) return null
        val method = parts[0].uppercase(Locale.US)
        val rawPath = parts[1].substringBefore('?')
        if (method != "GET" && method != "POST") return null
        var contentLength = 0
        for (i in 1 until lines.size) {
            val line = lines[i]
            val idx = line.indexOf(':')
            if (idx <= 0) continue
            val name = line.substring(0, idx).trim().lowercase(Locale.US)
            val value = line.substring(idx + 1).trim()
            if (name == "transfer-encoding" && value.contains("chunked", true)) {
                return null
            }
            if (name == "content-length") {
                contentLength = value.toIntOrNull() ?: return null
            }
        }
        if (contentLength < 0 || contentLength > MAX_JSON_BODY_BYTES) return null
        val body = ByteArray(contentLength)
        var read = 0
        while (read < contentLength) {
            val n = input.read(body, read, contentLength - read)
            if (n <= 0) return null
            read += n
        }
        return ParsedHttpReq(method, rawPath, String(body, Charsets.UTF_8))
    }

    private fun writeJson(output: OutputStream, status: Int, json: String) {
        writeResponse(output, status, "application/json", json.toByteArray(Charsets.UTF_8))
    }

    private fun writeResponse(output: OutputStream, status: Int, contentType: String, body: ByteArray) {
        val reason = when (status) {
            200 -> "OK"
            400 -> "Bad Request"
            401 -> "Unauthorized"
            403 -> "Forbidden"
            404 -> "Not Found"
            409 -> "Conflict"
            410 -> "Gone"
            416 -> "Range Not Satisfiable"
            426 -> "Upgrade Required"
            429 -> "Too Many Requests"
            504 -> "Gateway Timeout"
            else -> "Error"
        }
        val head = "HTTP/1.1 $status $reason\r\n" +
            "Content-Type: $contentType\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Connection: close\r\n\r\n"
        output.write(head.toByteArray(Charsets.US_ASCII))
        output.write(body)
        output.flush()
    }

    private fun isPrivateLanAddress(addr: InetAddress?): Boolean {
        if (addr == null) return false
        if (addr.isLoopbackAddress || addr.isSiteLocalAddress || addr.isLinkLocalAddress) return true
        val raw = addr.address
        if (raw.size == 16) {
            val b0 = raw[0].toInt() and 0xff
            if (b0 and 0xfe == 0xfc) return true
        }
        return false
    }

    private fun listLocalLanEndpoints(port: Int): List<String> {
        val urls = mutableListOf<String>()
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress && isPrivateLanAddress(addr)) {
                        val url = "https://${addr.hostAddress}:$port"
                        if (!urls.contains(url)) urls.add(url)
                    }
                }
            }
        }
        if (urls.isEmpty()) {
            urls.add("https://127.0.0.1:$port")
        }
        return urls
    }

    private fun loadOrCreateIdentity(): TlsIdentity {
        val dir = File(context.filesDir, TLS_DIR)
        if (!dir.exists()) dir.mkdirs()
        val keyFile = File(dir, KEY_FILE)
        val certFile = File(dir, CERT_FILE)
        if (keyFile.isFile && certFile.isFile) {
            runCatching {
                val keyBytes = keyFile.readBytes()
                val certBytes = certFile.readBytes()
                val priv = KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(keyBytes))
                val cert = CertificateFactory.getInstance("X.509")
                    .generateCertificate(ByteArrayInputStream(certBytes)) as X509Certificate
                cert.checkValidity()
                return TlsIdentity(cert, priv, sha256Hex(cert.encoded))
            }
        }
        val kpg = KeyPairGenerator.getInstance("EC")
        kpg.initialize(ECGenParameterSpec("secp256r1"), secureRandom)
        val pair = kpg.generateKeyPair()
        val certDer = buildSelfSignedX509V3(pair)
        val cert = CertificateFactory.getInstance("X.509")
            .generateCertificate(ByteArrayInputStream(certDer)) as X509Certificate
        FileOutputStream(keyFile).use { it.write(pair.private.encoded) }
        FileOutputStream(certFile).use { it.write(certDer) }
        return TlsIdentity(cert, pair.private, sha256Hex(cert.encoded))
    }

    private fun buildSslContext(identity: TlsIdentity): SSLContext {
        val ks = KeyStore.getInstance(KeyStore.getDefaultType())
        val pass = "vega-sync".toCharArray()
        ks.load(null, pass)
        ks.setKeyEntry("vega-sync-lan", identity.privateKey, pass, arrayOf(identity.cert))
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        kmf.init(ks, pass)
        return SSLContext.getInstance("TLS").apply {
            init(kmf.keyManagers, null, secureRandom)
        }
    }

    private fun buildSelfSignedX509V3(pair: KeyPair): ByteArray {
        val serial = ByteArray(16).also {
            secureRandom.nextBytes(it)
            it[0] = (it[0].toInt() and 0x7f).toByte()
            if (it[0] == 0.toByte()) it[0] = 1
        }
        val fmt = SimpleDateFormat("yyyyMMddHHmmss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        val now = System.currentTimeMillis()
        val notBefore = fmt.format(Date(now - 86_400_000L))
        val notAfter = fmt.format(Date(now + 10L * 365L * 86_400_000L))

        val version = derTlv(0xa0.toByte(), derTlv(0x02, byteArrayOf(0x02)))
        val sigAlg = derSeq(derOid(OID_ECDSA_SHA256))
        val dn = derSeq(derSet(derSeq(derOid(OID_CN), derTlv(0x0c, "Vega Sync V2".toByteArray(Charsets.UTF_8)))))
        val validity = derSeq(derTlv(0x18, notBefore.toByteArray(Charsets.US_ASCII)), derTlv(0x18, notAfter.toByteArray(Charsets.US_ASCII)))

        val basicConstraints = derSeq(derOid(OID_BASIC_CONSTRAINTS), derTlv(0x01, byteArrayOf(0xff.toByte())), derOctet(derSeq()))
        val keyUsage = derSeq(derOid(OID_KEY_USAGE), derTlv(0x01, byteArrayOf(0xff.toByte())), derOctet(derTlv(0x03, byteArrayOf(0x07, 0x80.toByte()))))
        val eku = derSeq(derOid(OID_EXT_KEY_USAGE), derOctet(derSeq(derOid(OID_SERVER_AUTH))))
        val sanEntries = mutableListOf(
            derTlv(0x82.toByte(), "localhost".toByteArray(Charsets.US_ASCII)),
            derTlv(0x87.toByte(), byteArrayOf(127, 0, 0, 1)),
        )
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val addrs = ifaces.nextElement().inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress && isPrivateLanAddress(addr)) {
                        sanEntries.add(derTlv(0x87.toByte(), addr.address))
                    }
                }
            }
        }
        val san = derSeq(derOid(OID_SAN), derOctet(derSeq(*sanEntries.toTypedArray())))
        val extensions = derTlv(0xa3.toByte(), derSeq(basicConstraints, keyUsage, eku, san))

        val tbs = derSeq(
            version,
            derTlv(0x02, serial),
            sigAlg,
            dn,
            validity,
            dn,
            pair.public.encoded,
            extensions,
        )
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(pair.private, secureRandom)
        signer.update(tbs)
        val sig = signer.sign()
        return derSeq(tbs, sigAlg, derTlv(0x03, byteArrayOf(0x00) + sig))
    }

    private fun derLen(len: Int): ByteArray {
        if (len < 128) return byteArrayOf(len.toByte())
        val tmp = ByteArrayOutputStream()
        var n = len
        val stack = mutableListOf<Byte>()
        while (n > 0) {
            stack.add((n and 0xff).toByte())
            n = n ushr 8
        }
        tmp.write(0x80 or stack.size)
        for (i in stack.indices.reversed()) tmp.write(stack[i].toInt())
        return tmp.toByteArray()
    }

    private fun derTlv(tag: Byte, body: ByteArray): ByteArray {
        val len = derLen(body.size)
        return ByteArray(1 + len.size + body.size).also {
            it[0] = tag
            System.arraycopy(len, 0, it, 1, len.size)
            System.arraycopy(body, 0, it, 1 + len.size, body.size)
        }
    }

    private fun derSeq(vararg parts: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        for (p in parts) out.write(p)
        return derTlv(0x30, out.toByteArray())
    }

    private fun derSet(vararg parts: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        for (p in parts) out.write(p)
        return derTlv(0x31, out.toByteArray())
    }

    private fun derOid(oid: ByteArray): ByteArray = derTlv(0x06, oid)
    private fun derOctet(data: ByteArray): ByteArray = derTlv(0x04, data)

    private fun aesGcmSealFrame(key: ByteArray, aad: ByteArray, plaintext: ByteArray): ByteArray {
        val iv = ByteArray(GCM_IV_LEN).also { secureRandom.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(GCM_TAG_BITS, iv))
        cipher.updateAAD(aad)
        val ct = cipher.doFinal(plaintext)
        return ByteArray(iv.size + ct.size).also {
            System.arraycopy(iv, 0, it, 0, iv.size)
            System.arraycopy(ct, 0, it, iv.size, ct.size)
        }
    }

    private fun aesGcmDecrypt(key: ByteArray, iv: ByteArray, aad: ByteArray, ct: ByteArray): ByteArray {
        if (iv.size != GCM_IV_LEN || ct.size < GCM_TAG_BYTES) {
            throw IllegalArgumentException("Invalid GCM envelope")
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(GCM_TAG_BITS, iv))
        cipher.updateAAD(aad)
        return cipher.doFinal(ct)
    }

    private fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun hexToBytes(hex: String): ByteArray {
        val clean = hex.trim().lowercase(Locale.US)
        if (clean.length % 2 != 0) throw IllegalArgumentException("Invalid hex")
        return ByteArray(clean.length / 2) { i ->
            clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
    }
}
