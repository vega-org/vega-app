package com.vega

import android.util.Log
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.ReactCookieJarContainer
import okhttp3.Cache
import okhttp3.ConnectionPool
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.dnsoverhttps.DnsOverHttps
import java.io.EOFException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.Socket
import java.net.SocketAddress
import java.net.URI
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import javax.net.SocketFactory

private const val TAG = "DohOkHttpFactory"

enum class DohProvider(val displayName: String, val url: String, val bootstrapIps: List<String>) {
    CLOUDFLARE("Cloudflare", "https://1.1.1.1/dns-query", listOf("1.1.1.1", "1.0.0.1")),
    GOOGLE("Google", "https://dns.google/dns-query", listOf("8.8.8.8", "8.8.4.4")),
    ADGUARD("AdGuard", "https://dns.adguard-dns.com/dns-query", listOf("94.140.14.14", "94.140.15.15")),
}

class DohOkHttpFactory(private val cacheDir: File) : OkHttpClientFactory {

    companion object {
        @Volatile
        var instance: DohOkHttpFactory? = null
            private set
    }

    init {
        instance = this
    }

    @Volatile
    var enabled: Boolean = true

    @Volatile
    var currentProvider: DohProvider = DohProvider.CLOUDFLARE

    @Volatile
    var customUrl: String? = null

    @Volatile
    var warpProxyPort: Int? = null

    @Volatile
    var byeDpiProxyPort: Int? = null

    @Volatile
    var webViewProxyEnabled: Boolean = true

    @Volatile
    var externalPlayerProxyEnabled: Boolean = true

    // Every client made here (network module, Fresco images, downloads) shares one pool, so
    // turning WARP or ByeDPI on or off can drop all open connections. Otherwise a client keeps
    // reusing connections opened before the switch, which bypass the new route.
    private val connectionPool = ConnectionPool()

    fun evictConnections() {
        connectionPool.evictAll()
    }

    fun isDohOrProxyActive(): Boolean {
        return enabled ||
            (warpProxyPort != null && warpProxyPort!! > 0) ||
            (byeDpiProxyPort != null && byeDpiProxyPort!! > 0)
    }

    fun resolveAddresses(hostname: String): List<InetAddress> {
        return getActiveDns().lookup(hostname)
    }

    private var cachedDoh: DnsOverHttps? = null
    private var lastConfigKey: String = ""

    @Synchronized
    private fun getActiveDns(): Dns {
        // ByeDPI connects to the address resolved here, so it needs DoH even when the user turned
        // DoH off: ISP DNS returns the block page address for blocked sites.
        if (!enabled && byeDpiProxyPort == null) return Dns.SYSTEM

        val configKey = "${currentProvider.name}_$customUrl"
        if (cachedDoh != null && lastConfigKey == configKey) {
            return FallbackDns(cachedDoh!!)
        }

        return try {
            val dnsCache = Cache(File(cacheDir, "dns_cache"), 5L * 1024 * 1024)
            val bootstrapClient = OkHttpClient.Builder()
                .cache(dnsCache)
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .build()

            val url = customUrl?.takeIf { it.isNotBlank() } ?: currentProvider.url

            val builder = DnsOverHttps.Builder()
                .client(bootstrapClient)
                .url(url.toHttpUrl())

            if (customUrl == null || customUrl!!.isBlank()) {
                val ips = currentProvider.bootstrapIps.map { InetAddress.getByName(it) }
                builder.bootstrapDnsHosts(ips)
            }

            val doh = builder.build()
            VegaLog.i(TAG, "DoH configured with ${customUrl ?: currentProvider.displayName}")
            
            cachedDoh = doh
            lastConfigKey = configKey
            FallbackDns(doh)
        } catch (e: Exception) {
            VegaLog.e(TAG, "Failed to build DoH, falling back to system DNS", e)
            Dns.SYSTEM
        }
    }

    private inner class DynamicDns : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            return getActiveDns().lookup(hostname)
        }
    }

    override fun createNewNetworkModuleClient(): OkHttpClient {
        return OkHttpClient.Builder()
            .dns(DynamicDns())
            .connectionPool(connectionPool)
            .retryOnConnectionFailure(true)
            .cookieJar(ReactCookieJarContainer())
            .socketFactory(ByeDpiSocketFactory())
            .proxySelector(object : ProxySelector() {
                override fun select(uri: URI?): List<Proxy> {
                    val host = uri?.host?.lowercase()
                    if (host != null && (host == "127.0.0.1" || host == "localhost")) {
                        return listOf(Proxy.NO_PROXY)
                    }
                    val warpPort = warpProxyPort
                    if (warpPort != null && warpPort > 0) {
                        VegaLog.d(TAG, "Routing ${uri?.host} through WARP SOCKS5 proxy on port $warpPort")
                        // WARP only: a direct fallback would quietly send requests past WARP,
                        // straight into the block.
                        return listOf(Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", warpPort)))
                    }
                    // For ByeDPI, return Proxy.NO_PROXY so OkHttp resolves DNS via DoH,
                    // and ByeDpiSocketFactory routes the TCP connection to ByeDPI with the resolved IP!
                    return listOf(Proxy.NO_PROXY)
                }

                override fun connectFailed(uri: URI?, sa: SocketAddress?, ioe: IOException?) {
                    // One failed site is not a dead proxy; WarpModule clears the port when the
                    // proxy process exits.
                    VegaLog.w(TAG, "Proxy connection failed for $uri: ${ioe?.message}")
                }
            })
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .build()
    }
}

class ByeDpiSocketFactory : SocketFactory() {
    override fun createSocket(): Socket {
        return ByeDpiSocket()
    }

    override fun createSocket(host: String?, port: Int): Socket {
        val socket = ByeDpiSocket()
        socket.connect(InetSocketAddress(host, port))
        return socket
    }

    override fun createSocket(host: String?, port: Int, localHost: InetAddress?, localPort: Int): Socket {
        val socket = ByeDpiSocket()
        socket.bind(InetSocketAddress(localHost, localPort))
        socket.connect(InetSocketAddress(host, port))
        return socket
    }

    override fun createSocket(host: InetAddress?, port: Int): Socket {
        val socket = ByeDpiSocket()
        socket.connect(InetSocketAddress(host, port))
        return socket
    }

    override fun createSocket(address: InetAddress?, port: Int, localAddress: InetAddress?, localPort: Int): Socket {
        val socket = ByeDpiSocket()
        socket.bind(InetSocketAddress(localAddress, localPort))
        socket.connect(InetSocketAddress(address, port))
        return socket
    }
}

class ByeDpiSocket : Socket() {

    override fun connect(endpoint: SocketAddress?, timeout: Int) {
        val byeDpiPort = DohOkHttpFactory.instance?.byeDpiProxyPort
        val inetEndpoint = endpoint as? InetSocketAddress

        val hostAddress = inetEndpoint?.address
        val hostName = inetEndpoint?.hostString?.lowercase()
        val isLocal = hostName == "127.0.0.1" || hostName == "localhost" ||
                hostAddress?.isLoopbackAddress == true

        if (byeDpiPort == null || byeDpiPort <= 0 || isLocal || inetEndpoint == null) {
            super.connect(endpoint, timeout)
            return
        }

        try {
            // 1. Connect underlying socket to local ByeDPI proxy
            super.connect(InetSocketAddress("127.0.0.1", byeDpiPort), timeout)
        } catch (e: Exception) {
            // ByeDpiModule clears the port when the process exits; a failure here must not
            // silently switch every later connection to direct.
            VegaLog.w(TAG, "ByeDPI connection failed on port $byeDpiPort: ${e.message}")
            throw e
        }

        val oldSoTimeout = soTimeout
        soTimeout = if (timeout > 0) timeout else 10000

        try {
            val input = getInputStream()
            val output = getOutputStream()
            performSocks5ConnectHandshake(
                input = input,
                output = output,
                targetHost = inetEndpoint.hostString ?: "",
                targetPort = inetEndpoint.port,
                resolvedIp = hostAddress?.address,
            )
        } catch (e: Exception) {
            // Usually one unreachable address; OkHttp tries the next one, still through ByeDPI.
            VegaLog.w(TAG, "ByeDPI handshake failed on port $byeDpiPort: ${e.message}")
            throw e
        } finally {
            soTimeout = oldSoTimeout
        }
    }
}

internal fun parseIpLiteralBytes(rawHost: String): ByteArray? {
    var host = rawHost.trim()
    if (host.startsWith("[") && host.endsWith("]") && host.length > 2) {
        host = host.substring(1, host.length - 1)
    }
    val zoneIdx = host.indexOf('%')
    if (zoneIdx >= 0) {
        host = host.substring(0, zoneIdx)
    }
    if (host.isEmpty()) return null
    val ipv4Parts = host.split('.')
    if (ipv4Parts.size == 4 && ipv4Parts.all { it.isNotEmpty() && it.length <= 3 && it.all(Char::isDigit) }) {
        val bytes = ByteArray(4)
        for (i in 0 until 4) {
            val num = ipv4Parts[i].toIntOrNull() ?: return null
            if (num !in 0..255) return null
            bytes[i] = num.toByte()
        }
        return bytes
    }
    if (host.contains(':') && host.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' || it == ':' || it == '.' }) {
        return try {
            InetAddress.getByName(host).address
        } catch (_: Exception) {
            null
        }
    }
    return null
}

private fun readSocksFully(input: InputStream, buffer: ByteArray) {
    var offset = 0
    while (offset < buffer.size) {
        val bytesRead = input.read(buffer, offset, buffer.size - offset)
        if (bytesRead < 0) {
            throw EOFException("Unexpected EOF during SOCKS5 handshake")
        }
        offset += bytesRead
    }
}

internal fun performSocks5ConnectHandshake(
    input: InputStream,
    output: OutputStream,
    targetHost: String,
    targetPort: Int,
    resolvedIp: ByteArray? = null,
) {
    if (targetPort !in 1..65535) {
        throw IOException("Invalid SOCKS5 target port: $targetPort")
    }

    // 1. SOCKS5 greeting: VER=5, NMETHODS=1, METHOD=0 (No Authentication)
    output.write(byteArrayOf(0x05, 0x01, 0x00))
    output.flush()

    val greetingResp = ByteArray(2)
    readSocksFully(input, greetingResp)
    if (greetingResp[0] != 0x05.toByte() || greetingResp[1] != 0x00.toByte()) {
        throw IOException("SOCKS5 greeting failed: ver=${greetingResp[0]}, auth=${greetingResp[1]}")
    }

    // 2. SOCKS5 request: VER=5, CMD=1 (CONNECT), RSV=0, ATYP
    val targetIp = resolvedIp ?: parseIpLiteralBytes(targetHost)
    if (targetIp != null) {
        if (targetIp.size != 4 && targetIp.size != 16) {
            throw IOException("Unsupported IP address length: ${targetIp.size}")
        }
        val atyp = if (targetIp.size == 4) 0x01.toByte() else 0x04.toByte()
        val req = ByteArray(4 + targetIp.size + 2)
        req[0] = 0x05
        req[1] = 0x01
        req[2] = 0x00
        req[3] = atyp
        System.arraycopy(targetIp, 0, req, 4, targetIp.size)
        req[req.size - 2] = (targetPort ushr 8).toByte()
        req[req.size - 1] = (targetPort and 0xFF).toByte()
        output.write(req)
        output.flush()
    } else {
        var domain = targetHost.trim()
        if (domain.startsWith("[") && domain.endsWith("]") && domain.length > 2) {
            domain = domain.substring(1, domain.length - 1)
        }
        val domainBytes = domain.toByteArray(Charsets.UTF_8)
        if (domainBytes.isEmpty() || domainBytes.size > 255) {
            throw IOException("Invalid SOCKS5 domain host: $targetHost")
        }
        val req = ByteArray(4 + 1 + domainBytes.size + 2)
        req[0] = 0x05
        req[1] = 0x01
        req[2] = 0x00
        req[3] = 0x03.toByte() // DOMAIN
        req[4] = domainBytes.size.toByte()
        System.arraycopy(domainBytes, 0, req, 5, domainBytes.size)
        req[req.size - 2] = (targetPort ushr 8).toByte()
        req[req.size - 1] = (targetPort and 0xFF).toByte()
        output.write(req)
        output.flush()
    }

    // 3. SOCKS5 response header: VER, REP, RSV, ATYP
    val respHeader = ByteArray(4)
    readSocksFully(input, respHeader)
    val rep = respHeader[1].toInt() and 0xFF
    if (rep != 0x00) {
        throw IOException("SOCKS5 connect error code: $rep")
    }

    // Consume bound address
    when (respHeader[3].toInt() and 0xFF) {
        0x01 -> readSocksFully(input, ByteArray(6))
        0x03 -> {
            val len = input.read()
            if (len < 0) throw EOFException("Unexpected EOF reading SOCKS5 domain length")
            readSocksFully(input, ByteArray(len + 2))
        }
        0x04 -> readSocksFully(input, ByteArray(18))
        else -> throw IOException("Unsupported SOCKS5 ATYP: ${respHeader[3]}")
    }
}

internal fun connectSocks5(
    socket: Socket,
    proxyHost: String,
    proxyPort: Int,
    targetHost: String,
    targetPort: Int,
    timeoutMs: Int = 15_000,
): Socket {
    try {
        socket.connect(InetSocketAddress(proxyHost, proxyPort), timeoutMs)
        socket.soTimeout = timeoutMs
        performSocks5ConnectHandshake(
            input = socket.getInputStream(),
            output = socket.getOutputStream(),
            targetHost = targetHost,
            targetPort = targetPort,
        )
        return socket
    } catch (e: Exception) {
        try { socket.close() } catch (_: Exception) {}
        throw e
    }
}

private class FallbackDns(private val primary: DnsOverHttps) : Dns {
    override fun lookup(hostname: String): List<InetAddress> {
        val trimmed = hostname.trim()
        val isIpLiteral = trimmed.isNotEmpty() &&
            (trimmed.contains(':') || trimmed.all { it.isDigit() || it == '.' })
        if (isIpLiteral || CommonProxyServer.isLocalOrPrivateHostname(trimmed)) {
            return Dns.SYSTEM.lookup(hostname)
        }
        return try {
            Nat64Dns.networkAddresses(primary.lookup(hostname))
        } catch (e: Exception) {
            // DnsOverHttps reports a real NXDOMAIN and network failures (timeout, TLS error,
            // blocked resolver) alike as UnknownHostException. Only NXDOMAIN is a final answer.
            if (e is UnknownHostException && e.message?.contains("NXDOMAIN", ignoreCase = true) == true) {
                throw e
            }
            if (e is UnknownHostException && DohOkHttpFactory.instance?.enabled != true) {
                return Dns.SYSTEM.lookup(hostname)
            }
            VegaLog.w(TAG, "DoH transient error for $hostname, retrying once", e)
            try {
                Nat64Dns.networkAddresses(primary.lookup(hostname))
            } catch (retryErr: Exception) {
                VegaLog.w(TAG, "DoH retry failed for $hostname, filtering system DNS fallback", retryErr)
                val sys = Dns.SYSTEM.lookup(hostname).filterNot { CommonProxyServer.isBlockedAddress(it) }
                if (sys.isEmpty()) {
                    throw UnknownHostException("Blocked or poisoned DNS response rejected for $hostname")
                }
                Nat64Dns.networkAddresses(sys)
            }
        }
    }
}
