package com.vega

import android.util.Log
import com.facebook.react.bridge.*
import org.libtorrent4j.*
import org.libtorrent4j.alerts.*
import org.libtorrent4j.swig.settings_pack
import java.io.File
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class TorrentModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "TorrentModule"
        private const val STREAM_STARTUP_BYTES = 8L * 1024L * 1024L
        // When resuming, only the container header is needed from the start of the file.
        private const val RESUME_HEADER_BYTES = 2L * 1024L * 1024L
        // MKV Cues and a trailing MP4 moov live here; players read them before playing.
        private const val STREAM_TAIL_BYTES = 2L * 1024L * 1024L
        // Many magnets from providers carry no trackers, which leaves peer discovery to
        // the DHT alone. These public trackers find peers in a few seconds.
        private val PUBLIC_TRACKERS = listOf(
            "udp://tracker.opentrackr.org:1337/announce",
            "udp://open.demonii.com:1337/announce",
            "udp://open.stealth.si:80/announce",
            "udp://tracker.torrent.eu.org:451/announce",
            "udp://exodus.desync.com:6969/announce",
            "udp://explodie.org:6969/announce",
            "udp://tracker.tiny-vps.com:6969/announce",
            "udp://tracker.openbittorrent.com:6969/announce"
        )
        private const val WATCHDOG_INTERVAL_MS = 2_000L
        private const val METADATA_TIMEOUT_SECONDS = 60
        private const val STALL_REANNOUNCE_MS = 10_000L
        private const val STALL_RECONNECT_MS = 30_000L
        private const val REANNOUNCE_GAP_MS = 20_000L
        private const val RECONNECT_GAP_MS = 45_000L
        private const val KILL_SWITCH_ERROR_CODE = "WARP_KILL_SWITCH"
        private const val KILL_SWITCH_ERROR_MESSAGE =
            "Torrent blocked by WARP kill switch: Cloudflare WARP is not connected."
        private var sessionManager: SessionManager? = null
        private var streamServer: TorrentStreamServer? = null
        private val torrentHandles = ConcurrentHashMap<String, TorrentHandle>()
        private val torrentSavePaths = ConcurrentHashMap<String, String>()
        private val torrentOutputPaths = ConcurrentHashMap<String, String>()
        private val health = ConcurrentHashMap<String, StreamHealth>()
        private val removing = ConcurrentHashMap<String, Long>()
        private val userPaused = ConcurrentHashMap.newKeySet<String>()
        private var watchdog: java.util.concurrent.ScheduledExecutorService? = null
        private val lifecycleExecutor: java.util.concurrent.ExecutorService =
            java.util.concurrent.Executors.newSingleThreadExecutor { task ->
                Thread(task, "TorrentLifecycle").apply { isDaemon = true }
            }
        private val sessionLock = Any()

        private class KillSwitchBlockedException(message: String) : IllegalStateException(message)

        @Volatile
        private var disableSeeding: Boolean = false

        @Volatile
        private var routeThroughWarp: Boolean = true

        @Volatile
        private var killSwitch: Boolean = false

        @Volatile
        private var appliedKillSwitchBlocked: Boolean = false

        @Volatile
        private var activeWarpSocksPort: Int? = null

        @Volatile
        private var appliedWarpPort: Int? = null

        fun updateWarpProxyPort(port: Int?) {
            synchronized(sessionLock) {
                activeWarpSocksPort = port
                applyRuntimeSettingsLocked(reopenIfProxyChanged = true)
            }
        }

        private fun isKillSwitchBlockedLocked(): Boolean {
            val port = activeWarpSocksPort
            return killSwitch && (port == null || port <= 0)
        }

        private fun effectiveWarpPort(): Int? {
            val port = activeWarpSocksPort
            return if ((routeThroughWarp || killSwitch) && port != null && port > 0) port else null
        }

        private fun populateRuntimeSettings(sp: SettingsPack) {
            if (isKillSwitchBlockedLocked()) {
                // Fail-closed loopback blackhole: block peers, trackers, DNS, and DHT when WARP is disconnected.
                sp.setInteger(settings_pack.int_types.proxy_type.swigValue(), settings_pack.proxy_type_t.socks5.swigValue())
                sp.setString(settings_pack.string_types.proxy_hostname.swigValue(), "127.0.0.1")
                sp.setInteger(settings_pack.int_types.proxy_port.swigValue(), 1)
                sp.setBoolean(settings_pack.bool_types.proxy_hostnames.swigValue(), true)
                sp.setBoolean(settings_pack.bool_types.proxy_peer_connections.swigValue(), true)
                sp.setBoolean(settings_pack.bool_types.proxy_tracker_connections.swigValue(), true)
                sp.setBoolean(settings_pack.bool_types.anonymous_mode.swigValue(), true)
                sp.setEnableDht(false)
                sp.setEnableLsd(false)
                sp.setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), false)
                sp.setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), false)
                sp.setBoolean(settings_pack.bool_types.enable_incoming_tcp.swigValue(), false)
                sp.setBoolean(settings_pack.bool_types.enable_incoming_utp.swigValue(), false)
                sp.listenInterfaces("127.0.0.1:0")
            } else {
                val warpPort = effectiveWarpPort()
                if (warpPort != null) {
                    sp.setInteger(settings_pack.int_types.proxy_type.swigValue(), settings_pack.proxy_type_t.socks5.swigValue())
                    sp.setString(settings_pack.string_types.proxy_hostname.swigValue(), "127.0.0.1")
                    sp.setInteger(settings_pack.int_types.proxy_port.swigValue(), warpPort)
                    sp.setBoolean(settings_pack.bool_types.proxy_hostnames.swigValue(), true)
                    sp.setBoolean(settings_pack.bool_types.proxy_peer_connections.swigValue(), true)
                    sp.setBoolean(settings_pack.bool_types.proxy_tracker_connections.swigValue(), true)
                    sp.setBoolean(settings_pack.bool_types.anonymous_mode.swigValue(), true)
                    sp.setEnableDht(true)
                    sp.setEnableLsd(false)
                    sp.setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), false)
                    sp.setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), false)
                    sp.setBoolean(settings_pack.bool_types.enable_incoming_tcp.swigValue(), false)
                    sp.setBoolean(settings_pack.bool_types.enable_incoming_utp.swigValue(), false)
                    sp.listenInterfaces("127.0.0.1:0")
                } else {
                    sp.setInteger(settings_pack.int_types.proxy_type.swigValue(), settings_pack.proxy_type_t.none.swigValue())
                    sp.setString(settings_pack.string_types.proxy_hostname.swigValue(), "")
                    sp.setInteger(settings_pack.int_types.proxy_port.swigValue(), 0)
                    sp.setBoolean(settings_pack.bool_types.proxy_hostnames.swigValue(), false)
                    sp.setBoolean(settings_pack.bool_types.proxy_peer_connections.swigValue(), false)
                    sp.setBoolean(settings_pack.bool_types.proxy_tracker_connections.swigValue(), false)
                    sp.setBoolean(settings_pack.bool_types.anonymous_mode.swigValue(), false)
                    sp.setEnableDht(true)
                    sp.setEnableLsd(true)
                    sp.setBoolean(settings_pack.bool_types.enable_upnp.swigValue(), true)
                    sp.setBoolean(settings_pack.bool_types.enable_natpmp.swigValue(), true)
                    sp.setBoolean(settings_pack.bool_types.enable_incoming_tcp.swigValue(), true)
                    sp.setBoolean(settings_pack.bool_types.enable_incoming_utp.swigValue(), true)
                    sp.listenInterfaces("0.0.0.0:0,[::]:0")
                }
            }

            // The session upload limiter also covers handshakes and metadata requests.
            // Restrict piece uploads via the choker, leaving control traffic unthrottled.
            sp.setInteger(settings_pack.int_types.upload_rate_limit.swigValue(), 0)
            sp.setInteger(
                settings_pack.int_types.choking_algorithm.swigValue(),
                settings_pack.choking_algorithm_t.fixed_slots_choker.swigValue(),
            )
            if (disableSeeding) {
                sp.setInteger(settings_pack.int_types.unchoke_slots_limit.swigValue(), 0)
                sp.setInteger(settings_pack.int_types.active_seeds.swigValue(), 0)
                sp.setInteger(settings_pack.int_types.allowed_fast_set_size.swigValue(), 0)
                sp.setBoolean(settings_pack.bool_types.seeding_outgoing_connections.swigValue(), false)
            } else {
                sp.setInteger(settings_pack.int_types.unchoke_slots_limit.swigValue(), 8)
                sp.setInteger(settings_pack.int_types.active_seeds.swigValue(), 5)
                sp.setInteger(settings_pack.int_types.allowed_fast_set_size.swigValue(), 5)
                sp.setBoolean(settings_pack.bool_types.seeding_outgoing_connections.swigValue(), true)
            }
        }

        private fun applyRuntimeSettingsLocked(reopenIfProxyChanged: Boolean) {
            val sm = sessionManager
            if (sm == null || !sm.isRunning) {
                return
            }
            val nextBlocked = isKillSwitchBlockedLocked()
            val nextPort = if (nextBlocked) null else effectiveWarpPort()
            val networkChanged = nextBlocked != appliedKillSwitchBlocked || nextPort != appliedWarpPort
            if (nextBlocked) {
                try { sm.pause() } catch (_: Exception) {}
                for (th in torrentHandles.values) {
                    try { if (th.isValid) th.pause() } catch (_: Exception) {}
                }
                val sp = SettingsPack()
                populateRuntimeSettings(sp)
                sm.applySettings(sp)
                if (reopenIfProxyChanged && networkChanged) {
                    sm.reopenNetworkSockets()
                }
                appliedKillSwitchBlocked = true
                appliedWarpPort = null
                VegaLog.d(TAG, "WARP kill switch engaged: paused torrent session and blackholed sockets")
            } else {
                val sp = SettingsPack()
                populateRuntimeSettings(sp)
                sm.applySettings(sp)
                if (reopenIfProxyChanged && networkChanged) {
                    sm.reopenNetworkSockets()
                }
                if (appliedKillSwitchBlocked) {
                    try { sm.resume() } catch (_: Exception) {}
                    val now = System.currentTimeMillis()
                    for ((hash, th) in torrentHandles) {
                        if (hash !in userPaused && th.isValid) {
                            health[hash]?.lastProgressAt = now
                            try {
                                th.unsetFlags(TorrentFlags.AUTO_MANAGED)
                                th.resume()
                            } catch (_: Exception) {}
                        }
                    }
                }
                appliedKillSwitchBlocked = false
                appliedWarpPort = nextPort
                VegaLog.d(
                    TAG,
                    "Applied torrent runtime settings: warpPort=$nextPort, disableSeeding=$disableSeeding, killSwitch=$killSwitch",
                )
            }
        }

        fun configureRuntime(disableSeeding: Boolean, routeThroughWarp: Boolean, killSwitch: Boolean) {
            synchronized(sessionLock) {
                this.disableSeeding = disableSeeding
                this.routeThroughWarp = routeThroughWarp
                this.killSwitch = killSwitch
                applyRuntimeSettingsLocked(reopenIfProxyChanged = true)
            }
        }
    }

    override fun getName(): String = "TorrentModule"

    private fun streamCacheDir(): File = File(reactApplicationContext.cacheDir, "torrents")

    private fun legacyStreamDir(): File = File(reactApplicationContext.filesDir, "torrents")

    private fun hasActiveTorrentIn(dir: File): Boolean {
        val dirPath = try { dir.canonicalPath } catch (_: Exception) { dir.absolutePath }
        val prefix = dirPath + File.separator
        return torrentSavePaths.values.any { saved ->
            val savedPath = try { File(saved).canonicalPath } catch (_: Exception) { saved }
            savedPath == dirPath || savedPath.startsWith(prefix)
        }
    }

    private fun cleanupStaleStreamDirs() {
        for (dir in listOf(legacyStreamDir(), streamCacheDir())) {
            if (dir.exists() && !hasActiveTorrentIn(dir)) {
                try {
                    dir.deleteRecursively()
                } catch (e: Exception) {
                    VegaLog.w(TAG, "Failed to clean stale torrent dir ${dir.absolutePath}", e)
                }
            }
        }
    }

    private fun ensureSession(): SessionManager {
        synchronized(sessionLock) {
            if (isKillSwitchBlockedLocked()) {
                throw KillSwitchBlockedException(KILL_SWITCH_ERROR_MESSAGE)
            }
            sessionManager?.let { if (it.isRunning) return it }

            val sm = SessionManager(false)
            val sp = SettingsPack()
            sp.setEnableDht(true)
            sp.setEnableLsd(true)
            sp.listenInterfaces("0.0.0.0:0,[::]:0")
            sp.setDhtBootstrapNodes("router.bittorrent.com:6881,dht.transmissionbt.com:6881,router.utorrent.com:6881,dht.aelitis.com:6881")
            // Streaming waits on single pieces, so a slow peer must not hold a block for
            // libtorrent's default 20 s (piece) or 60 s (request) before it is re-requested.
            sp.setInteger(settings_pack.int_types.piece_timeout.swigValue(), 12)
            sp.setInteger(settings_pack.int_types.request_timeout.swigValue(), 25)
            sp.setInteger(settings_pack.int_types.peer_connect_timeout.swigValue(), 7)
            sp.setInteger(settings_pack.int_types.max_out_request_queue.swigValue(), 1500)
            sp.setInteger(settings_pack.int_types.active_downloads.swigValue(), 12)
            sp.setInteger(settings_pack.int_types.active_limit.swigValue(), 30)
            // Connect to more peers right after adding, so the first pieces arrive sooner.
            sp.setInteger(settings_pack.int_types.torrent_connect_boost.swigValue(), 60)
            sp.setInteger(settings_pack.int_types.connection_speed.swigValue(), 60)
            sp.setBoolean(settings_pack.bool_types.strict_end_game_mode.swigValue(), false)
            sp.setBoolean(settings_pack.bool_types.announce_to_all_trackers.swigValue(), true)
            sp.setBoolean(settings_pack.bool_types.announce_to_all_tiers.swigValue(), true)
            // mmapped files fault with SIGBUS when they are truncated or replaced behind
            // libtorrent's back (cache cleanup, user delete, storage manager). Regular
            // pread/pwrite returns a clean error instead of killing the process.
            sp.setInteger(settings_pack.int_types.mmap_file_size_cutoff.swigValue(), Int.MAX_VALUE)
            populateRuntimeSettings(sp)

            sm.addListener(object : AlertListener {
                override fun types(): IntArray? = null
                override fun alert(alert: Alert<*>) {
                    when (alert) {
                        is ListenSucceededAlert, is ListenFailedAlert, is UdpErrorAlert, is DhtErrorAlert,
                        is DhtBootstrapAlert, is TrackerErrorAlert, is TrackerReplyAlert ->
                            VegaLog.d(TAG, "Session ${alert.type()}: ${alert.message()}")
                    }
                }
            })
            sm.start(SessionParams(sp))
            sessionManager = sm
            appliedKillSwitchBlocked = false
            appliedWarpPort = effectiveWarpPort()
            cleanupStaleStreamDirs()
            VegaLog.d(TAG, "SessionManager started, running=${sm.isRunning}, warpPort=$appliedWarpPort, disableSeeding=$disableSeeding")
            ensureWatchdog()
            return sm
        }
    }

    // Auto-managed torrents beyond active_downloads stay paused in libtorrent's queue.
    private fun takeControl(th: TorrentHandle?) {
        if (synchronized(sessionLock) { isKillSwitchBlockedLocked() }) return
        if (th == null || !th.isValid) return
        try {
            th.unsetFlags(TorrentFlags.AUTO_MANAGED)
            th.resume()
        } catch (_: Exception) {}
    }

    private fun ensureWatchdog() {
        if (watchdog != null) return
        val executor = java.util.concurrent.Executors.newSingleThreadScheduledExecutor { task ->
            Thread(task, "TorrentWatchdog").apply { isDaemon = true }
        }
        executor.scheduleWithFixedDelay({
            try { checkStreams() } catch (e: Throwable) { VegaLog.w(TAG, "Watchdog failed: ${e.message}") }
        }, WATCHDOG_INTERVAL_MS, WATCHDOG_INTERVAL_MS, TimeUnit.MILLISECONDS)
        watchdog = executor
    }

    // Progress is payload bytes received, not verified pieces: a 16 MB piece can take
    // a minute on a slow swarm while data keeps arriving.
    private fun checkStreams() {
        val now = System.currentTimeMillis()
        for ((hash, h) in health) {
            synchronized(sessionLock) {
                if (isKillSwitchBlockedLocked()) return
                val sm = sessionManager ?: return
                if (!sm.isRunning) return
                val th = try { sm.find(Sha1Hash.parseHex(hash)) } catch (_: Exception) { null }
                if (th == null || !th.isValid) return@synchronized
                val st = try { th.status() } catch (_: Exception) { return@synchronized }
                val received = st.totalPayloadDownload()
                val idle = hash in userPaused || (st.hasMetadata() && (st.isFinished || st.isSeeding))
                if (received > h.received || idle) {
                    h.received = received
                    h.lastProgressAt = now
                    h.action = ""
                    return@synchronized
                }
                if (received < h.received) h.received = received
                val stalled = now - h.lastProgressAt
                // Give magnets a fresh connection attempt before the metadata deadline.
                val reconnectAfter = if (!st.hasMetadata() && st.numPeers() == 0) 15_000L else STALL_RECONNECT_MS
                val reconnect = stalled >= reconnectAfter && now - h.lastReconnectAt >= RECONNECT_GAP_MS
                val reannounce = stalled >= STALL_REANNOUNCE_MS && now - h.lastReannounceAt >= REANNOUNCE_GAP_MS
                if (!reconnect && !reannounce) return@synchronized
                h.recoveries++
                h.lastReannounceAt = now
                VegaLog.w(TAG, "Stream $hash: no data for ${stalled / 1000}s (metadata=${st.hasMetadata()} " +
                    "peers=${st.numPeers()} seeds=${st.numSeeds()} known=${st.listPeers()} " +
                    "candidates=${st.connectCandidates()} dht=${sm.dhtNodes()}): " +
                    if (reconnect) "reconnecting" else "re-announcing")
                try {
                    if (reconnect) {
                        h.lastReconnectAt = now
                        h.action = "reconnecting"
                        // A network change leaves the listen and DHT sockets dead.
                        if (sm.dhtNodes() == 0L) sm.reopenNetworkSockets()
                        th.pause()
                        th.resume()
                    } else {
                        h.action = "searching"
                    }
                    th.unsetFlags(TorrentFlags.AUTO_MANAGED)
                    th.resume()
                    th.forceReannounce(0, -1, TorrentHandle.IGNORE_MIN_INTERVAL)
                    th.forceDHTAnnounce()
                } catch (e: Exception) {
                    VegaLog.w(TAG, "Recovery of $hash failed: ${e.message}")
                }
            }
        }
    }

    private fun ensureServer(): TorrentStreamServer {
        synchronized(sessionLock) {
            streamServer?.let { return it }
            val server = TorrentStreamServer()
            server.sessionManager = ensureSession()
            server.start()
            streamServer = server
            VegaLog.d(TAG, "Stream server started on port ${server.listeningPort}")
            return server
        }
    }

    private fun withPublicTrackers(magnet: String): String {
        val builder = StringBuilder(magnet)
        for (tracker in PUBLIC_TRACKERS) {
            val encoded = java.net.URLEncoder.encode(tracker, "UTF-8")
            if (!magnet.contains(encoded) && !magnet.contains(tracker)) {
                builder.append("&tr=").append(encoded)
            }
        }
        return builder.toString()
    }

    private fun loadTorrentInfo(source: String): TorrentInfo {
        if (!source.startsWith("https://", true) && !source.startsWith("http://", true)) {
            require(source.length <= 4096 && !source.contains(0.toChar())) { "Invalid torrent file path" }
            return TorrentInfo(File(source))
        }
        val port = synchronized(sessionLock) {
            if (isKillSwitchBlockedLocked()) throw KillSwitchBlockedException(KILL_SWITCH_ERROR_MESSAGE)
            effectiveWarpPort()
        }
        val proxy = if (port == null) java.net.Proxy.NO_PROXY else
            java.net.Proxy(java.net.Proxy.Type.SOCKS, java.net.InetSocketAddress("127.0.0.1", port))
        val client = okhttp3.OkHttpClient.Builder()
            .proxy(proxy)
            .callTimeout(30, TimeUnit.SECONDS)
            .build()
        val request = okhttp3.Request.Builder().url(source).build()
        client.newCall(request).execute().use { response ->
            require(response.isSuccessful) { "Torrent metadata request failed (HTTP ${response.code})" }
            val body = requireNotNull(response.body) { "Empty torrent response" }
            val limit = 16L * 1024 * 1024
            require(body.contentLength() <= limit && !body.source().request(limit + 1)) {
                "Torrent metadata exceeds 16 MiB"
            }
            return TorrentInfo(body.bytes())
        }
    }

    private fun sanitizeMagnet(magnet: String): String? {
        val trimmed = magnet.trim()
        if (trimmed.length > 8192 || !trimmed.startsWith("magnet:?", ignoreCase = true)) {
            return null
        }
        val params = trimmed.substringAfter('?').split('&')
        if (params.none { it.startsWith("xt=", ignoreCase = true) }) return null
        val kept = ArrayList<String>(params.size)
        for (param in params) {
            if (!param.startsWith("tr=", ignoreCase = true)) {
                kept.add(param)
                continue
            }
            val raw = param.substring(3)
            val decoded = try {
                java.net.URLDecoder.decode(raw, "UTF-8")
            } catch (_: Exception) {
                continue
            }
            if (isSafeTrackerUrl(decoded)) {
                kept.add("tr=" + java.net.URLEncoder.encode(decoded, "UTF-8"))
            }
        }
        if (kept.isEmpty()) return null
        return "magnet:?" + kept.joinToString("&")
    }

    private fun isSafeTrackerUrl(value: String): Boolean {
        if (value.isEmpty() || value.length > 2048) return false
        return try {
            val uri = URI(value)
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https" && scheme != "udp" &&
                scheme != "ws" && scheme != "wss") return false
            val host = uri.host
            if (host.isNullOrEmpty() || host.length > 253) return false
            if (host.any { it.isWhitespace() || it == '/' || it == '\\' }) return false
            val port = uri.port
            if (port != -1 && (port < 1 || port > 65535)) return false
            true
        } catch (_: Exception) {
            false
        }
    }

    @ReactMethod
    fun setTorrentConfig(
        disableSeeding: Boolean,
        routeThroughWarp: Boolean,
        killSwitch: Boolean,
        promise: Promise,
    ) {
        lifecycleExecutor.execute {
            try {
                configureRuntime(disableSeeding, routeThroughWarp, killSwitch)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CONFIG_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSession(promise: Promise) {
        lifecycleExecutor.execute {
            try {
                synchronized(sessionLock) {
                    watchdog?.shutdownNow()
                    watchdog = null
                    val sm = sessionManager
                    sessionManager = null
                    appliedKillSwitchBlocked = false
                    appliedWarpPort = null
                    for ((hash, th) in torrentHandles) {
                        try {
                            if (th.isValid) {
                                th.pause()
                                sm?.remove(th)
                            }
                        } catch (_: Exception) {}
                        streamServer?.unregisterTorrent(hash)
                    }
                    torrentHandles.clear()
                    torrentSavePaths.clear()
                    torrentOutputPaths.clear()
                    health.clear()
                    userPaused.clear()
                    removing.clear()
                    try { streamServer?.stop() } catch (_: Exception) {}
                    streamServer = null
                    try { sm?.stop() } catch (_: Exception) {}
                }
                cleanupStaleStreamDirs()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("STOP_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun initEngine(promise: Promise) {
        try {
            val sm = ensureSession()
            val server = ensureServer()
            val result = WritableNativeMap().apply {
                putBoolean("running", sm.isRunning)
                putInt("streamPort", server.listeningPort)
            }
            promise.resolve(result)
        } catch (e: KillSwitchBlockedException) {
            promise.reject(KILL_SWITCH_ERROR_CODE, e.message, e)
        } catch (e: Exception) {
            VegaLog.e(TAG, "initEngine failed", e)
            promise.reject("INIT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun addTorrent(magnetOrUrl: String, outputFolder: String?, fileName: String?, promise: Promise) {
        Thread {
            try {
                val source = magnetOrUrl.trim()
                val magnet = if (source.startsWith("magnet:", true)) {
                    sanitizeMagnet(source) ?: return@Thread promise.reject(
                        "TORRENT_INVALID_MAGNET", "The magnet link is malformed")
                } else null
                val info = if (magnet == null) loadTorrentInfo(source) else null
                val expectedHash = info?.infoHash()?.toHex()?.lowercase()
                    ?: Regex("btih:([a-fA-F0-9]{40})", RegexOption.IGNORE_CASE)
                        .find(requireNotNull(magnet))?.groupValues?.get(1)?.lowercase()
                    ?: return@Thread promise.reject("TORRENT_INVALID_MAGNET", "Missing torrent info hash")

                val sm = ensureSession()
                val server = ensureServer()
                val downloadDir = outputFolder ?: streamCacheDir().absolutePath
                File(downloadDir).mkdirs()

                userPaused.remove(expectedHash)
                if (removing.remove(expectedHash) != null) {
                    var waits = 0
                    while (waits < 50 && sm.find(Sha1Hash.parseHex(expectedHash))?.isValid == true) {
                        Thread.sleep(100)
                        waits++
                    }
                }

                // Check both our Map and the actual C++ session manager
                var existing = torrentHandles[expectedHash]
                if (existing == null) {
                    existing = sm.find(Sha1Hash.parseHex(expectedHash))
                    if (existing != null && existing.isValid) {
                        torrentHandles[expectedHash] = existing
                        torrentSavePaths[expectedHash] = downloadDir
                    }
                }

                if (existing != null && existing.isValid) {
                    takeControl(existing)
                    try {
                        if (existing.status().hasMetadata()) {
                            health.putIfAbsent(expectedHash, StreamHealth())
                            server.registerTorrent(expectedHash, File(downloadDir))
                            promise.resolve(buildTorrentInfo(existing))
                            return@Thread
                        }
                    } catch (e: Exception) {
                        torrentHandles.remove(expectedHash)
                        torrentSavePaths.remove(expectedHash)
                    }
                }

                var addError: String? = null
                val metadataLatch = CountDownLatch(1)

                val listener = object : AlertListener {
                    override fun types(): IntArray? = null
                    override fun alert(alert: Alert<*>) {
                        when (alert) {
                            is AddTorrentAlert -> {
                                if (alert.error().isError) {
                                    addError = alert.error().toString()
                                    metadataLatch.countDown()
                                    return
                                }
                                val th = alert.handle()
                                val alertHash = try { th.infoHash().toHex().lowercase() } catch(_: Exception) { return }
                                if (alertHash != expectedHash) return
                                VegaLog.d(TAG, "Alert: AddTorrentAlert for $alertHash")

                                try {
                                    // alert.handle() points into recycled alert storage, so store the session handle.
                                    sm.find(Sha1Hash.parseHex(alertHash))?.let {
                                        torrentHandles[alertHash] = it
                                        takeControl(it)
                                    }
                                    torrentSavePaths[alertHash] = downloadDir
                                    if (th.status().hasMetadata()) {
                                        metadataLatch.countDown()
                                    }
                                } catch(_: Exception) {}
                            }
                            is MetadataReceivedAlert -> {
                                val alertHash = try { alert.handle().infoHash().toHex().lowercase() } catch(_: Exception) { return }
                                if (alertHash != expectedHash) return
                                VegaLog.d(TAG, "Alert: MetadataReceivedAlert for $alertHash")
                                metadataLatch.countDown()
                            }
                            is MetadataFailedAlert -> {
                                val alertHash = try { alert.handle().infoHash().toHex().lowercase() } catch(_: Exception) { return }
                                if (alertHash != expectedHash) return
                                VegaLog.d(TAG, "Alert: MetadataFailedAlert for $alertHash")
                                // A bad metadata block is recoverable. Libtorrent retries other peers.
                                VegaLog.w(TAG, "Invalid metadata received, waiting for another peer")
                            }
                            is TorrentErrorAlert -> {
                                val alertHash = try { alert.handle().infoHash().toHex().lowercase() } catch(_: Exception) { return }
                                if (alertHash == expectedHash) {
                                    VegaLog.e(TAG, "Alert: TorrentErrorAlert for $alertHash - ${alert.error().message}")
                                }
                            }
                            is TorrentRemovedAlert -> {
                                val alertHash = try { alert.handle().infoHash().toHex().lowercase() } catch(_: Exception) { return }
                                if (alertHash == expectedHash) {
                                    VegaLog.d(TAG, "Alert: TorrentRemovedAlert for $alertHash")
                                }
                            }
                        }
                    }
                }

                sm.addListener(listener)

                health.putIfAbsent(expectedHash, StreamHealth())
                try {
                    if (info != null) {
                        sm.download(info, File(downloadDir))
                    } else {
                        sm.download(withPublicTrackers(requireNotNull(magnet)), File(downloadDir), TorrentFlags.AUTO_MANAGED)
                    }
                } catch (e: Exception) {
                    sm.removeListener(listener)
                    health.remove(expectedHash)
                    throw e
                }

                // download() ignores a torrent already in the session, so take control here too.
                val added = sm.find(Sha1Hash.parseHex(expectedHash))
                takeControl(added)
                if (added?.status()?.hasMetadata() == true) {
                    metadataLatch.countDown()
                }

                VegaLog.d(TAG, "Waiting for metadata (${METADATA_TIMEOUT_SECONDS}s timeout)...")
                var gotMetadata = false
                for (waited in 5..METADATA_TIMEOUT_SECONDS step 5) {
                    if (synchronized(sessionLock) { isKillSwitchBlockedLocked() }) {
                        sm.removeListener(listener)
                        val stale = sm.find(Sha1Hash.parseHex(expectedHash))
                        if (stale != null) try { sm.remove(stale) } catch (_: Exception) {}
                        expectedHash.let {
                            health.remove(it)
                            torrentHandles.remove(it)
                            torrentSavePaths.remove(it)
                        }
                        promise.reject(KILL_SWITCH_ERROR_CODE, KILL_SWITCH_ERROR_MESSAGE)
                        return@Thread
                    }
                    val notified = metadataLatch.await(5, TimeUnit.SECONDS)
                    if (addError != null) break
                    // Alert delivery can race listener registration or a second add of the same hash.
                    val current = sm.find(Sha1Hash.parseHex(expectedHash))
                    if (notified || current?.status(true)?.hasMetadata() == true) {
                        gotMetadata = true
                        break
                    }
                    logMetadataWait(sm, expectedHash, waited)
                }
                VegaLog.d(TAG, "Metadata wait done: gotMetadata=$gotMetadata, addError=$addError")
                sm.removeListener(listener)

                if (addError != null) {
                    health.remove(expectedHash)
                    promise.reject("ADD_ERROR", addError)
                    return@Thread
                }

                if (!gotMetadata) {
                    val stale = sm.find(Sha1Hash.parseHex(expectedHash))
                    val status = runCatching { stale?.status(true) }.getOrNull()
                    val connected = status?.numPeers() ?: 0
                    val known = maxOf(status?.listPeers() ?: 0, connected)
                    VegaLog.w(TAG, "Metadata timeout: known=$known connected=$connected dht=${sm.dhtNodes()}")
                    if (stale != null) try { sm.remove(stale) } catch (_: Exception) {}
                    expectedHash.let {
                        health.remove(it)
                        torrentHandles.remove(it)
                        torrentSavePaths.remove(it)
                    }
                    if (known == 0) {
                        promise.reject("NO_PEERS", "No peers found for this torrent in $METADATA_TIMEOUT_SECONDS s")
                    } else {
                        promise.reject("TIMEOUT", "Torrent metadata timed out after $METADATA_TIMEOUT_SECONDS s ($connected connected, $known known peers)")
                    }
                    return@Thread
                }

                val finalHashHex = expectedHash
                
                val th = sm.find(Sha1Hash.parseHex(finalHashHex))
                VegaLog.d(TAG, "Found handle for $finalHashHex: valid=${th?.isValid}, hasMetadata=${try { th?.status()?.hasMetadata() } catch(_:Exception) { "error" }}")
                if (th == null || !th.isValid) {
                    promise.reject("INVALID_HANDLE", "Torrent handle became invalid after addition")
                    return@Thread
                }
                
                try {
                    torrentHandles[finalHashHex] = th
                    torrentSavePaths[finalHashHex] = downloadDir
                    if (th.status().hasMetadata()) {
                        if (fileName != null) {
                            try {
                                val ti = th.torrentFile()
                                if (ti != null) {
                                    var maxIdx = 0
                                    var maxSize = 0L
                                    val fs = ti.files()
                                    for (i in 0 until fs.numFiles()) {
                                        val size = fs.fileSize(i)
                                        if (size > maxSize) {
                                            maxSize = size
                                            maxIdx = i
                                        }
                                    }
                                    if (maxSize > 0) {
                                        val originalPath = fs.filePath(maxIdx)
                                        val ext = File(originalPath).extension
                                        val newName = if (ext.isNotEmpty()) "$fileName.$ext" else fileName
                                        th.renameFile(maxIdx, newName)
                                        torrentOutputPaths[finalHashHex] = File(downloadDir, newName).absolutePath
                                        VegaLog.d(TAG, "Renamed torrent file $originalPath to $newName")
                                    }
                                }
                            } catch (e: Exception) {
                                VegaLog.e(TAG, "Failed to rename torrent file", e)
                            }
                        }
                        
                        server.registerTorrent(finalHashHex, File(downloadDir))
                        VegaLog.d(TAG, "Registered torrent with stream server: $finalHashHex")
                    }
                    promise.resolve(buildTorrentInfo(th))
                } catch(e: Exception) {
                    promise.reject("INVALID_HANDLE", "Torrent handle error: ${e.message}")
                }

            } catch (e: KillSwitchBlockedException) {
                promise.reject(KILL_SWITCH_ERROR_CODE, e.message, e)
            } catch (e: Exception) {
                VegaLog.e(TAG, "addTorrent failed", e)
                promise.reject("ADD_ERROR", e.message, e)
            }
        }.start()
    }

    @ReactMethod
    fun getStats(infoHash: String, promise: Promise) {
        try {
            val sm = sessionManager
            if (sm == null || !sm.isRunning) {
                promise.reject("NOT_RUNNING", "Torrent session is not active")
                return
            }
            val th = try { sm.find(Sha1Hash.parseHex(infoHash)) } catch(e: Exception) { null }
            if (th == null || !th.isValid) {
                promise.reject("NOT_FOUND", "Torrent handle not found or invalid")
                return
            }
            
            val status = try { th.status() } catch(e: Exception) {
                promise.reject("INVALID_HANDLE", "Torrent handle is no longer valid")
                return
            }
            val killSwitchBlocked = synchronized(sessionLock) { appliedKillSwitchBlocked }
            
            val result = WritableNativeMap().apply {
                putString(
                    "state",
                    if (killSwitchBlocked) "WARP disconnected (paused)" else mapState(status.state()),
                )
                putDouble("progress", status.progress().toDouble())
                putDouble("downloadRate", if (killSwitchBlocked) 0.0 else status.downloadRate().toDouble())
                putDouble("uploadRate", if (killSwitchBlocked) 0.0 else status.uploadRate().toDouble())
                putInt("numPeers", status.numPeers())
                putInt("numSeeds", status.numSeeds())
                putDouble("totalDone", status.totalDone().toDouble())
                putDouble("totalWanted", status.totalWanted().toDouble())
                putBoolean("hasMetadata", status.hasMetadata())
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("STATS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getStreamUrl(infoHash: String, fileIndex: Int, promise: Promise) {
        try {
            val server = ensureServer()
            var filename = "video.mp4"
            val th = try { ensureSession().find(Sha1Hash.parseHex(infoHash)) } catch(e: Exception) { null }
            if (th != null && th.isValid) {
                try {
                    val ti = th.torrentFile()
                    filename = ti.files().fileName(fileIndex)
                } catch(e: Exception) {}
            }
            val encodedFilename = java.net.URLEncoder.encode(filename, "UTF-8").replace("+", "%20")
            val url = "http://127.0.0.1:${server.listeningPort}/stream/$infoHash/$fileIndex/$encodedFilename"
            promise.resolve(url)
        } catch (e: KillSwitchBlockedException) {
            promise.reject(KILL_SWITCH_ERROR_CODE, e.message, e)
        } catch (e: Exception) {
            promise.reject("STREAM_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun prepareVideoFile(
        infoHash: String,
        fileIndex: Int,
        resuming: Boolean,
        fullDownload: Boolean,
        promise: Promise
    ) {
        Thread {
            try {
                VegaLog.d(TAG, "prepareVideoFile: infoHash=$infoHash, fileIndex=$fileIndex")
                val sm = ensureSession()
                val th = sm.find(Sha1Hash.parseHex(infoHash))
                if (th == null || !th.isValid) {
                    promise.reject("NOT_FOUND", "Torrent handle not found or invalid")
                    return@Thread
                }
                
                if (!th.status().hasMetadata()) {
                    promise.reject("NO_METADATA", "No metadata yet")
                    return@Thread
                }
                
                val ti = try { th.torrentFile() } catch(e: Exception) { null }
                if (ti == null) {
                    promise.reject("INVALID_HANDLE", "Torrent handle invalid")
                    return@Thread
                }
                
                val fs = ti.files()
                if (fileIndex >= fs.numFiles() || fileIndex < 0) {
                    promise.reject("INVALID_INDEX", "File index out of bounds")
                    return@Thread
                }
                
                val fileOffset = fs.fileOffset(fileIndex)
                val fileSize = fs.fileSize(fileIndex)
                val pieceLength = ti.pieceLength().toLong()
                val startPiece = (fileOffset / pieceLength).toInt()
                // A resumed video starts mid-file, so fetching the opening minutes first
                // would only compete with the header, the index and the resume point.
                val startupBytes = minOf(fileSize, if (resuming) RESUME_HEADER_BYTES else STREAM_STARTUP_BYTES)
                val startupEndOffset = fileOffset + startupBytes - 1L
                val startupEndPiece = (startupEndOffset / pieceLength).toInt()

                th.unsetFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD)
                // The video file stays at normal priority: a file set to IGNORE has its
                // pieces stored in libtorrent's part file, not the real file the stream
                // server reads. Full download also skips the other files; limited download
                // leaves file priorities alone and skips pieces instead.
                streamServer?.setFullDownload(infoHash, fullDownload)
                val filePriorities = if (fullDownload) {
                    Priority.array(Priority.IGNORE, fs.numFiles())
                } else {
                    th.filePriorities()
                }
                filePriorities[fileIndex] = Priority.DEFAULT
                applyFilePriorities(th, filePriorities)
                if (!fullDownload) {
                    // Only the pieces marked below and by the stream server download.
                    th.prioritizePieces(Priority.array(Priority.IGNORE, ti.numPieces()))
                }

                for (pieceIndex in startPiece..startupEndPiece) {
                    if (!th.havePiece(pieceIndex)) {
                        th.piecePriority(pieceIndex, Priority.TOP_PRIORITY)
                        th.setPieceDeadline(pieceIndex, 1000 + (pieceIndex - startPiece) * 250)
                    }
                }

                val endPiece = ((fileOffset + fileSize - 1L) / pieceLength).toInt()
                val tailStartPiece = maxOf(
                    startupEndPiece + 1,
                    ((fileOffset + maxOf(0L, fileSize - STREAM_TAIL_BYTES)) / pieceLength).toInt()
                )
                for (pieceIndex in tailStartPiece..endPiece) {
                    if (!th.havePiece(pieceIndex)) {
                        th.piecePriority(pieceIndex, Priority.TOP_PRIORITY)
                        th.setPieceDeadline(pieceIndex, 2000)
                    }
                }

                VegaLog.d(
                    TAG,
                    "prepareVideoFile: file=$fileIndex, pieces=$startPiece-$startupEndPiece, startupBytes=$startupBytes, resuming=$resuming, fullDownload=$fullDownload"
                )

                var waitCount = 0
                while (th.isValid && waitCount < 3000) {
                    if (synchronized(sessionLock) { isKillSwitchBlockedLocked() }) {
                        promise.reject(KILL_SWITCH_ERROR_CODE, KILL_SWITCH_ERROR_MESSAGE)
                        return@Thread
                    }
                    if (th.havePiece(startPiece)) {
                        promise.resolve(true)
                        return@Thread
                    }
                    Thread.sleep(100)
                    waitCount++
                }

                if (!th.isValid) {
                    promise.reject("INVALID_HANDLE", "Torrent handle became invalid while preparing video")
                } else {
                    promise.reject("TIMEOUT", "Timed out waiting for the first video piece")
                }
            } catch (e: KillSwitchBlockedException) {
                promise.reject(KILL_SWITCH_ERROR_CODE, e.message, e)
            } catch (e: Exception) {
                promise.reject("PREPARE_ERROR", e.message, e)
            }
        }.start()
    }

    @ReactMethod
    fun getFiles(infoHash: String, promise: Promise) {
        try {
            val sm = sessionManager
            if (sm == null || !sm.isRunning) {
                promise.reject("NOT_RUNNING", "Torrent session is not active")
                return
            }
            val th = try { sm.find(Sha1Hash.parseHex(infoHash)) } catch(e: Exception) { null }
            if (th == null || !th.isValid) {
                promise.reject("NOT_FOUND", "Torrent handle not found or invalid")
                return
            }

            val status = try { th.status() } catch(e: Exception) {
                promise.reject("INVALID_HANDLE", "Torrent handle is no longer valid")
                return
            }

            if (!status.hasMetadata()) {
                promise.reject("NO_METADATA", "Torrent metadata not available")
                return
            }

            val ti = try { th.torrentFile() } catch(e: Exception) { null }
            if (ti == null) {
                promise.reject("INVALID_HANDLE", "Torrent handle invalid")
                return
            }
            val files = WritableNativeArray()
            val fs = ti.files()
            for (i in 0 until fs.numFiles()) {
                val file = WritableNativeMap().apply {
                    putInt("index", i)
                    putString("name", fs.fileName(i))
                    putString("path", fs.filePath(i))
                    putDouble("size", fs.fileSize(i).toDouble())
                }
                files.pushMap(file)
            }
            promise.resolve(files)
        } catch (e: Exception) {
            promise.reject("FILES_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun pauseTorrent(infoHash: String, promise: Promise) {
        try {
            userPaused.add(infoHash)
            val sm = sessionManager
            if (sm == null || !sm.isRunning) {
                promise.resolve(null)
                return
            }
            val th = try { sm.find(Sha1Hash.parseHex(infoHash)) } catch(e: Exception) { null }
            th?.pause()
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("PAUSE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun resumeTorrent(infoHash: String, promise: Promise) {
        try {
            val sm = ensureSession()
            synchronized(sessionLock) {
                if (isKillSwitchBlockedLocked()) {
                    throw KillSwitchBlockedException(KILL_SWITCH_ERROR_MESSAGE)
                }
                userPaused.remove(infoHash)
                health[infoHash]?.lastProgressAt = System.currentTimeMillis()
                val th = try { sm.find(Sha1Hash.parseHex(infoHash)) } catch(e: Exception) { null }
                th?.resume()
            }
            promise.resolve(null)
        } catch (e: KillSwitchBlockedException) {
            promise.reject(KILL_SWITCH_ERROR_CODE, e.message, e)
        } catch (e: Exception) {
            promise.reject("RESUME_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun completeTorrent(infoHash: String, promise: Promise) {
        try {
            val outputPath = torrentOutputPaths[infoHash]
            if (outputPath == null) {
                promise.reject("OUTPUT_NOT_FOUND", "Torrent output path is unavailable")
                return
            }
            val outputFile = File(outputPath)
            if (!outputFile.exists() || outputFile.length() <= 0L) {
                promise.reject("OUTPUT_NOT_FOUND", "Torrent output file is missing")
                return
            }
            val result = WritableNativeMap().apply {
                putBoolean("success", true)
                putString("outputPath", outputFile.absolutePath)
                putString("fileName", outputFile.name)
                putDouble("size", outputFile.length().toDouble())
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("COMPLETE_ERROR", e.message, e)
        }
    }

    // libtorrent applies file priorities on its disk thread and then recomputes every
    // piece priority from them, so piece priorities set before that finishes are lost.
    private fun applyFilePriorities(th: TorrentHandle, priorities: Array<Priority>) {
        if (th.filePriorities().contentEquals(priorities)) return
        th.prioritizeFiles(priorities)
        var waitCount = 0
        while (waitCount < 30 && !th.filePriorities().contentEquals(priorities)) {
            Thread.sleep(100)
            waitCount++
        }
    }

    @ReactMethod
    fun setStreamDuration(infoHash: String, durationSeconds: Double, promise: Promise) {
        streamServer?.setDuration(infoHash, durationSeconds)
        promise.resolve(true)
    }

    @ReactMethod
    fun deleteTorrent(infoHash: String, deleteFiles: Boolean, promise: Promise) {
        VegaLog.e(TAG, "deleteTorrent called for infoHash: $infoHash, deleteFiles: $deleteFiles")
        try {
            val sm = sessionManager
            val th = if (sm != null && sm.isRunning) {
                try { sm.find(Sha1Hash.parseHex(infoHash)) } catch(e: Exception) { null }
            } else null
            
            val pathsToDelete = mutableListOf<String>()
            val savePath = torrentSavePaths[infoHash]
            torrentOutputPaths[infoHash]?.let { pathsToDelete.add(it) }
            if (deleteFiles && th != null && savePath != null) {
                try {
                    val ti = th.torrentFile()
                    if (ti != null) {
                        val fs = ti.files()
                        for (i in 0 until fs.numFiles()) {
                            // If we renamed the file, we can't easily query th for the new name without extra bindings.
                            // But libtorrent's session remove(th) might not delete files.
                            // We will delete the original file paths.
                            pathsToDelete.add(File(savePath, fs.filePath(i)).absolutePath)
                        }
                    }
                } catch (_: Exception) {}
            }
            
            if (th != null && sm != null) {
                removing[infoHash] = System.currentTimeMillis()
                try { th.pause() } catch (_: Exception) {}
                try { sm.remove(th) } catch (_: Exception) {}
            }

            streamServer?.unregisterTorrent(infoHash)
            health.remove(infoHash)
            userPaused.remove(infoHash)
            torrentHandles.remove(infoHash)
            torrentSavePaths.remove(infoHash)
            torrentOutputPaths.remove(infoHash)

            val saveRoot = savePath?.let { path ->
                try { File(path).canonicalFile } catch (_: Exception) { File(path) }
            }
            for (path in pathsToDelete) {
                try { 
                    val f = File(path)
                    f.delete()
                    var parent = f.parentFile
                    while (parent != null) {
                        val canonicalParent = try { parent.canonicalFile } catch (_: Exception) { parent }
                        if (saveRoot != null && canonicalParent == saveRoot) break
                        if (parent.list()?.isEmpty() != true) break
                        if (!parent.delete()) break
                        parent = parent.parentFile
                    }
                } catch (_: Exception) {}
            }

            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("DELETE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun clearStreamCache(promise: Promise) {
        Thread {
            try {
                cleanupStaleStreamDirs()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CLEANUP_ERROR", e.message, e)
            }
        }.start()
    }

    private fun buildTorrentInfo(th: TorrentHandle): WritableMap {
        val hasMeta = try { th.status().hasMetadata() } catch(e: Exception) { false }
        val infoHash = try { th.infoHash().toHex().lowercase() } catch(e: Exception) { "" }
        
        val result = WritableNativeMap().apply {
            putString("infoHash", infoHash)
            putBoolean("hasMetadata", hasMeta)
        }

        if (hasMeta) {
            try {
                val ti = th.torrentFile()
                if (ti != null) {
                    result.putString("name", ti.name())
                    result.putDouble("totalSize", ti.totalSize().toDouble())
        
                    val files = WritableNativeArray()
                    val fs = ti.files()
                    for (i in 0 until fs.numFiles()) {
                        val file = WritableNativeMap().apply {
                            putInt("index", i)
                            putString("name", fs.fileName(i))
                            putString("path", fs.filePath(i))
                            putDouble("size", fs.fileSize(i).toDouble())
                        }
                        files.pushMap(file)
                    }
                    result.putArray("files", files)
                }
            } catch(e: Exception) {}
        }
        return result
    }

    private fun logMetadataWait(sm: SessionManager, hash: String?, waitedSeconds: Int) {
        try {
            val st = hash?.let { sm.find(Sha1Hash.parseHex(it)) }?.status()
            VegaLog.d(TAG, "Metadata wait ${waitedSeconds}s: state=${st?.state()} peers=${st?.numPeers()} " +
                "connections=${st?.numConnections()} known=${st?.listPeers()} queue=${st?.queuePosition()} " +
                "dhtNodes=${sm.dhtNodes()} torrents=${sm.swig().get_torrents().size} sessionPaused=${sm.isPaused}")
        } catch (e: Exception) {
            VegaLog.d(TAG, "Metadata wait ${waitedSeconds}s: status unavailable (${e.message})")
        }
    }

    private fun mapState(state: TorrentStatus.State): String {
        return when (state) {
            TorrentStatus.State.CHECKING_FILES -> "checking"
            TorrentStatus.State.DOWNLOADING_METADATA -> "metadata"
            TorrentStatus.State.DOWNLOADING -> "downloading"
            TorrentStatus.State.FINISHED -> "finished"
            TorrentStatus.State.SEEDING -> "seeding"
            TorrentStatus.State.CHECKING_RESUME_DATA -> "checking"
            else -> "unknown"
        }
    }
}

private class StreamHealth {
    @Volatile var received = 0L
    @Volatile var lastProgressAt = System.currentTimeMillis()
    @Volatile var lastReannounceAt = 0L
    @Volatile var lastReconnectAt = 0L
    @Volatile var recoveries = 0
    @Volatile var action = ""
}
