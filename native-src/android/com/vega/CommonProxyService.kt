package com.vega

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.ServiceInfo
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.Parcel
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.facebook.react.modules.network.OkHttpClientProvider
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class CommonProxyService : Service() {

    private data class ProxyConfigSnapshot(
        val dohEnabled: Boolean,
        val dohProviderName: String,
        val dohCustomUrl: String?,
        val warpProxyPort: Int,
        val byeDpiProxyPort: Int,
        val externalPlayerProxyEnabled: Boolean,
    )

    companion object {
        private const val TAG = "CommonProxyService"
        private const val CHANNEL_ID = "vega_common_proxy"
        private const val NOTIFICATION_ID = 4102
        private const val DESCRIPTOR = "com.vega.ICommonProxyService"
        private const val TX_REGISTER_RELAY = IBinder.FIRST_CALL_TRANSACTION + 0
        private const val TX_SYNC_CONFIG = IBinder.FIRST_CALL_TRANSACTION + 1
        private const val TX_START_BYEDPI = IBinder.FIRST_CALL_TRANSACTION + 2
        private const val TX_STOP_BYEDPI = IBinder.FIRST_CALL_TRANSACTION + 3
        private const val TX_GET_BYEDPI_STATUS = IBinder.FIRST_CALL_TRANSACTION + 4
        private const val TX_START_WARP = IBinder.FIRST_CALL_TRANSACTION + 5
        private const val TX_STOP_WARP = IBinder.FIRST_CALL_TRANSACTION + 6
        private const val TX_GET_WARP_STATUS = IBinder.FIRST_CALL_TRANSACTION + 7
        private const val FOREGROUND_WAIT_TIMEOUT_MS = 3000L
        private const val BIND_WAIT_TIMEOUT_MS = 5000L
        private const val SYNC_BIND_TIMEOUT_MS = 500L
        const val ACTION_STOP = "com.vega.action.STOP_COMMON_PROXY"

        @Volatile
        var isRunning: Boolean = false
            private set

        private val configExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()

        private class KeepAliveSlot {
            val lock = Any()
            @Volatile var conn: ServiceConnection? = null
        }

        private val byeDpiSlot = KeepAliveSlot()
        private val warpSlot = KeepAliveSlot()

        fun start(context: Context) {
            if (isRunning) return
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, CommonProxyService::class.java)
            try {
                ContextCompat.startForegroundService(appCtx, intent)
            } catch (e: Exception) {
                VegaLog.w(TAG, "Unable to start foreground proxy service: ${e.message}")
            }
        }

        fun stop(context: Context) {
            val appCtx = context.applicationContext
            try {
                appCtx.stopService(Intent(appCtx, CommonProxyService::class.java))
            } catch (_: Exception) {}
        }

        private fun captureConfigSnapshot(): ProxyConfigSnapshot {
            val factory = DohOkHttpFactory.instance
            return ProxyConfigSnapshot(
                dohEnabled = factory?.enabled ?: true,
                dohProviderName = (factory?.currentProvider ?: DohProvider.CLOUDFLARE).name,
                dohCustomUrl = factory?.customUrl,
                warpProxyPort = factory?.warpProxyPort ?: -1,
                byeDpiProxyPort = factory?.byeDpiProxyPort ?: -1,
                externalPlayerProxyEnabled = factory?.externalPlayerProxyEnabled ?: true,
            )
        }

        private fun writeConfigToParcel(parcel: Parcel, config: ProxyConfigSnapshot) {
            parcel.writeInt(if (config.dohEnabled) 1 else 0)
            parcel.writeString(config.dohProviderName)
            parcel.writeString(config.dohCustomUrl)
            parcel.writeInt(config.warpProxyPort)
            parcel.writeInt(config.byeDpiProxyPort)
            parcel.writeInt(if (config.externalPlayerProxyEnabled) 1 else 0)
        }

        private fun readConfigFromParcel(parcel: Parcel): ProxyConfigSnapshot {
            return ProxyConfigSnapshot(
                dohEnabled = parcel.readInt() != 0,
                dohProviderName = parcel.readString() ?: DohProvider.CLOUDFLARE.name,
                dohCustomUrl = parcel.readString(),
                warpProxyPort = parcel.readInt(),
                byeDpiProxyPort = parcel.readInt(),
                externalPlayerProxyEnabled = parcel.readInt() != 0,
            )
        }

        /**
         * Starts [CommonProxyService] in the `:proxy` process, waits until `startForeground()`
         * has completed, syncs DoH/WARP/ByeDPI settings, and registers the relay URL in `:proxy`.
         * Must not be called from the main/UI thread.
         */
        fun registerRelayInProxyProcess(
            context: Context,
            url: String,
            headers: Map<String, String>,
        ): String {
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, CommonProxyService::class.java)
            ContextCompat.startForegroundService(appCtx, intent)

            return withProxyService(appCtx, intent, Context.BIND_AUTO_CREATE, BIND_WAIT_TIMEOUT_MS) { serviceBinder, data, reply ->
                data.writeInterfaceToken(DESCRIPTOR)
                data.writeString(url)
                data.writeInt(headers.size)
                for ((k, v) in headers) {
                    data.writeString(k)
                    data.writeString(v)
                }
                writeConfigToParcel(data, captureConfigSnapshot())
                serviceBinder.transact(TX_REGISTER_RELAY, data, reply, 0)
                reply.readException()
                reply.readString()
                    ?: throw IllegalStateException("Empty relay URL returned from CommonProxyService")
            } ?: throw IllegalStateException("Timed out binding to CommonProxyService")
        }

        /**
         * Pushes updated DoH/WARP/ByeDPI settings to `:proxy` if [CommonProxyService] is
         * already running, without starting it when idle.
         */
        private fun isProxyProcessRunning(appCtx: Context): Boolean {
            val targetName = "${appCtx.packageName}:proxy"
            return try {
                val manager = appCtx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
                manager?.runningAppProcesses?.any { it.processName == targetName } == true
            } catch (_: Exception) {
                false
            }
        }

        fun syncConfigIfRunning(context: Context) {
            // A foreground relay can outlive the UI process. Bind without auto-create
            // so a restarted UI can update it without launching an idle service.
            val appCtx = context.applicationContext
            if (!isProxyProcessRunning(appCtx)) {
                return
            }
            configExecutor.execute {
                val intent = Intent(appCtx, CommonProxyService::class.java)
                try {
                    withProxyService(appCtx, intent, 0, SYNC_BIND_TIMEOUT_MS) { serviceBinder, data, reply ->
                        data.writeInterfaceToken(DESCRIPTOR)
                        writeConfigToParcel(data, captureConfigSnapshot())
                        serviceBinder.transact(TX_SYNC_CONFIG, data, reply, 0)
                        reply.readException()
                    }
                } catch (e: Exception) {
                    VegaLog.w(TAG, "Failed to sync proxy config to :proxy: ${e.message}")
                }
            }
        }

        /**
         * Starts ByeDPI inside the `:proxy` process and keeps a bound connection from the
         * main process while ByeDPI is active. Must not be called from the main/UI thread.
         */
        fun startByeDpiInProxyProcess(context: Context, customArgs: String?): Int {
            return transactWithKeepAlive(context, byeDpiSlot, "ByeDPI") { serviceBinder, data, reply ->
                data.writeInterfaceToken(DESCRIPTOR)
                data.writeString(customArgs)
                serviceBinder.transact(TX_START_BYEDPI, data, reply, 0)
                reply.readException()
                reply.readInt()
            }
        }

        fun stopByeDpiInProxyProcess(context: Context) {
            stopInProxyProcess(context, byeDpiSlot, TX_STOP_BYEDPI, "ByeDPI")
        }

        fun getByeDpiStatusInProxyProcess(context: Context): Pair<Boolean, Int?> {
            return getStatusInProxyProcess(context, TX_GET_BYEDPI_STATUS)
        }

        fun releaseByeDpiBinding(context: Context) {
            releaseKeepAliveBinding(context, byeDpiSlot)
        }

        /**
         * Starts WARP inside the `:proxy` process and keeps a bound connection from the
         * main process while WARP is active. Must not be called from the main/UI thread.
         */
        fun startWarpInProxyProcess(context: Context): WarpRunner.StartResult {
            return transactWithKeepAlive(context, warpSlot, "WARP") { serviceBinder, data, reply ->
                data.writeInterfaceToken(DESCRIPTOR)
                serviceBinder.transact(TX_START_WARP, data, reply, 0)
                reply.readException()
                val port = reply.readInt()
                val transport = reply.readString() ?: "HTTP/3"
                WarpRunner.StartResult(port, transport)
            }
        }

        fun stopWarpInProxyProcess(context: Context) {
            stopInProxyProcess(context, warpSlot, TX_STOP_WARP, "WARP")
        }

        fun getWarpStatusInProxyProcess(context: Context): Pair<Boolean, Int?> {
            return getStatusInProxyProcess(context, TX_GET_WARP_STATUS)
        }

        fun releaseWarpBinding(context: Context) {
            releaseKeepAliveBinding(context, warpSlot)
        }

        private inline fun <T> transactWithKeepAlive(
            context: Context,
            slot: KeepAliveSlot,
            label: String,
            block: (serviceBinder: IBinder, data: Parcel, reply: Parcel) -> T,
        ): T {
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, CommonProxyService::class.java)
            val bound = bindAndWait(appCtx, intent, Context.BIND_AUTO_CREATE, BIND_WAIT_TIMEOUT_MS)
                ?: throw IllegalStateException("Timed out binding to CommonProxyService for $label")
            val (conn, serviceBinder) = bound
            val data = Parcel.obtain()
            val reply = Parcel.obtain()
            try {
                val result = block(serviceBinder, data, reply)
                synchronized(slot.lock) {
                    val prev = slot.conn
                    slot.conn = conn
                    if (prev != null && prev !== conn) {
                        try { appCtx.unbindService(prev) } catch (_: Exception) {}
                    }
                }
                return result
            } catch (t: Throwable) {
                try { appCtx.unbindService(conn) } catch (_: Exception) {}
                throw t
            } finally {
                data.recycle()
                reply.recycle()
            }
        }

        private fun stopInProxyProcess(context: Context, slot: KeepAliveSlot, txCode: Int, label: String) {
            val appCtx = context.applicationContext
            if (!isProxyProcessRunning(appCtx)) {
                releaseKeepAliveBinding(appCtx, slot)
                return
            }
            val intent = Intent(appCtx, CommonProxyService::class.java)
            try {
                withProxyService(appCtx, intent, 0, SYNC_BIND_TIMEOUT_MS) { serviceBinder, data, reply ->
                    data.writeInterfaceToken(DESCRIPTOR)
                    serviceBinder.transact(txCode, data, reply, 0)
                    reply.readException()
                }
            } catch (e: Exception) {
                VegaLog.w(TAG, "Failed to stop $label in :proxy: ${e.message}")
            } finally {
                releaseKeepAliveBinding(appCtx, slot)
            }
        }

        private fun getStatusInProxyProcess(context: Context, txCode: Int): Pair<Boolean, Int?> {
            val appCtx = context.applicationContext
            if (!isProxyProcessRunning(appCtx)) {
                return Pair(false, null)
            }
            val intent = Intent(appCtx, CommonProxyService::class.java)
            return try {
                withProxyService(appCtx, intent, 0, SYNC_BIND_TIMEOUT_MS) { serviceBinder, data, reply ->
                    data.writeInterfaceToken(DESCRIPTOR)
                    serviceBinder.transact(txCode, data, reply, 0)
                    reply.readException()
                    val running = reply.readInt() != 0
                    val port = reply.readInt().takeIf { it > 0 }
                    Pair(running, port)
                } ?: Pair(false, null)
            } catch (_: Exception) {
                Pair(false, null)
            }
        }

        private fun releaseKeepAliveBinding(context: Context, slot: KeepAliveSlot) {
            val appCtx = context.applicationContext
            synchronized(slot.lock) {
                val conn = slot.conn
                slot.conn = null
                if (conn != null) {
                    try { appCtx.unbindService(conn) } catch (_: Exception) {}
                }
            }
        }

        private inline fun <T> withProxyService(
            appCtx: Context,
            intent: Intent,
            flags: Int,
            timeoutMs: Long,
            block: (serviceBinder: IBinder, data: Parcel, reply: Parcel) -> T,
        ): T? {
            val (conn, serviceBinder) = bindAndWait(appCtx, intent, flags, timeoutMs) ?: return null
            val data = Parcel.obtain()
            val reply = Parcel.obtain()
            return try {
                block(serviceBinder, data, reply)
            } finally {
                data.recycle()
                reply.recycle()
                try {
                    appCtx.unbindService(conn)
                } catch (_: Exception) {}
            }
        }

        private fun bindAndWait(
            appCtx: Context,
            intent: Intent,
            flags: Int,
            timeoutMs: Long,
        ): Pair<ServiceConnection, IBinder>? {
            val latch = CountDownLatch(1)
            val serviceBinder = AtomicReference<IBinder?>(null)
            val conn = object : ServiceConnection {
                override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
                    serviceBinder.set(service)
                    latch.countDown()
                }

                override fun onServiceDisconnected(name: ComponentName?) {
                    latch.countDown()
                }

                override fun onNullBinding(name: ComponentName?) {
                    latch.countDown()
                }

                override fun onBindingDied(name: ComponentName?) {
                    latch.countDown()
                }
            }
            val bound = try {
                appCtx.bindService(intent, conn, flags)
            } catch (e: Exception) {
                VegaLog.w(TAG, "bindService failed: ${e.message}")
                false
            }
            if (!bound) {
                try {
                    appCtx.unbindService(conn)
                } catch (_: Exception) {}
                return null
            }
            latch.await(timeoutMs, TimeUnit.MILLISECONDS)
            val resolved = serviceBinder.get()
            if (resolved == null) {
                try {
                    appCtx.unbindService(conn)
                } catch (_: Exception) {}
                return null
            }
            return Pair(conn, resolved)
        }
    }

    private val foregroundLock = Object()

    private var foregroundSeq = 0L

    private val proxyBinder = object : Binder() {
        override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
            when (code) {
                INTERFACE_TRANSACTION -> {
                    reply?.writeString(DESCRIPTOR)
                    return true
                }
                TX_REGISTER_RELAY -> {
                    data.enforceInterface(DESCRIPTOR)
                    val url = data.readString() ?: throw IllegalArgumentException("Missing relay URL")
                    val headerCount = data.readInt().coerceAtLeast(0)
                    val headers = LinkedHashMap<String, String>(headerCount)
                    for (i in 0 until headerCount) {
                        val k = data.readString() ?: ""
                        val v = data.readString() ?: ""
                        if (k.isNotEmpty()) headers[k] = v
                    }
                    val config = readConfigFromParcel(data)
                    applyConfigSnapshot(config)
                    awaitForegroundReady()
                    val relayedUrl = CommonProxyServer.registerRelayInCurrentProcess(url, headers)
                    reply?.writeNoException()
                    reply?.writeString(relayedUrl)
                    return true
                }
                TX_SYNC_CONFIG -> {
                    data.enforceInterface(DESCRIPTOR)
                    val config = readConfigFromParcel(data)
                    applyConfigSnapshot(config)
                    val shouldKeepRunning = config.externalPlayerProxyEnabled &&
                        (config.dohEnabled || config.warpProxyPort > 0 || config.byeDpiProxyPort > 0)
                    if (!shouldKeepRunning) {
                        CommonProxyServer.onForegroundServiceStoppedByUser()
                        exitForeground()
                    }
                    reply?.writeNoException()
                    return true
                }
                TX_START_BYEDPI -> {
                    data.enforceInterface(DESCRIPTOR)
                    val customArgs = data.readString()
                    val port = ByeDpiRunner.start(this@CommonProxyService, customArgs)
                    reply?.writeNoException()
                    reply?.writeInt(port)
                    return true
                }
                TX_STOP_BYEDPI -> {
                    data.enforceInterface(DESCRIPTOR)
                    ByeDpiRunner.stop()
                    reply?.writeNoException()
                    return true
                }
                TX_GET_BYEDPI_STATUS -> {
                    data.enforceInterface(DESCRIPTOR)
                    val running = ByeDpiRunner.isRunning()
                    val port = ByeDpiRunner.currentPort ?: -1
                    reply?.writeNoException()
                    reply?.writeInt(if (running) 1 else 0)
                    reply?.writeInt(port)
                    return true
                }
                TX_START_WARP -> {
                    data.enforceInterface(DESCRIPTOR)
                    val res = WarpRunner.start(this@CommonProxyService)
                    reply?.writeNoException()
                    reply?.writeInt(res.port)
                    reply?.writeString(res.transport)
                    return true
                }
                TX_STOP_WARP -> {
                    data.enforceInterface(DESCRIPTOR)
                    WarpRunner.stop()
                    reply?.writeNoException()
                    return true
                }
                TX_GET_WARP_STATUS -> {
                    data.enforceInterface(DESCRIPTOR)
                    val running = WarpRunner.isRunning()
                    val port = WarpRunner.currentPort ?: -1
                    reply?.writeNoException()
                    reply?.writeInt(if (running) 1 else 0)
                    reply?.writeInt(port)
                    return true
                }
            }
            return super.onTransact(code, data, reply, flags)
        }
    }

    private fun awaitForegroundReady() {
        val deadline = System.currentTimeMillis() + FOREGROUND_WAIT_TIMEOUT_MS
        synchronized(foregroundLock) {
            val initialSeq = foregroundSeq
            while (!isRunning) {
                if (foregroundSeq != initialSeq) {
                    throw IllegalStateException("CommonProxyService failed to enter foreground")
                }
                val remaining = deadline - System.currentTimeMillis()
                if (remaining <= 0) {
                    throw IllegalStateException("Timed out waiting for CommonProxyService foreground")
                }
                foregroundLock.wait(remaining)
            }
        }
    }

    private fun exitForeground() {
        synchronized(foregroundLock) {
            isRunning = false
            foregroundSeq++
            foregroundLock.notifyAll()
        }
        stopForegroundCompat()
        stopSelf()
    }

    override fun onCreate() {
        super.onCreate()
        CommonProxyServer.init(this)
    }

    override fun onBind(intent: Intent?): IBinder = proxyBinder

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            CommonProxyServer.onForegroundServiceStoppedByUser()
            exitForeground()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            CommonProxyServer.ensureStarted()
            synchronized(foregroundLock) {
                isRunning = true
                foregroundSeq++
                foregroundLock.notifyAll()
            }
        } catch (e: Exception) {
            VegaLog.w(TAG, "Failed to enter foreground: ${e.message}")
            exitForeground()
            return START_NOT_STICKY
        }
        return START_NOT_STICKY
    }

    // Android 15+ limits dataSync foreground services to 6 hours a day. The system calls this
    // when the limit is reached; the service must stop or the app crashes.
    override fun onTimeout(startId: Int, fgsType: Int) {
        VegaLog.w(TAG, "Foreground proxy service hit its time limit; stopping")
        CommonProxyServer.onForegroundServiceStoppedByUser()
        exitForeground()
    }

    override fun onDestroy() {
        synchronized(foregroundLock) {
            isRunning = false
            foregroundSeq++
            foregroundLock.notifyAll()
        }
        ByeDpiRunner.stop()
        WarpRunner.stop()
        CommonProxyServer.stopServer()
        stopForegroundCompat()
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (DohOkHttpFactory.instance?.isDohOrProxyActive() != true) {
            stopForegroundCompat()
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    private fun applyConfigSnapshot(config: ProxyConfigSnapshot) {
        val factory = DohOkHttpFactory.instance ?: return
        val provider = try {
            DohProvider.valueOf(config.dohProviderName)
        } catch (_: Exception) {
            DohProvider.CLOUDFLARE
        }
        val warpPort = config.warpProxyPort.takeIf { it > 0 }
        val byeDpiPort = config.byeDpiProxyPort.takeIf { it > 0 }
        val routingChanged = factory.enabled != config.dohEnabled ||
            factory.currentProvider != provider ||
            factory.customUrl != config.dohCustomUrl ||
            factory.warpProxyPort != warpPort ||
            factory.byeDpiProxyPort != byeDpiPort

        factory.enabled = config.dohEnabled
        factory.currentProvider = provider
        factory.customUrl = config.dohCustomUrl
        factory.warpProxyPort = warpPort
        factory.byeDpiProxyPort = byeDpiPort
        factory.externalPlayerProxyEnabled = config.externalPlayerProxyEnabled

        if (routingChanged) {
            try {
                factory.evictConnections()
                OkHttpClientProvider.getOkHttpClient().connectionPool.evictAll()
            } catch (_: Exception) {}
        }
    }

    private fun stopForegroundCompat() {
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {}
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java) ?: return
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Vega Background Proxy",
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    description = "Keeps Vega local DNS/bypass proxy active in background"
                    setShowBadge(false)
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    private fun buildNotification(): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(
                this,
                0,
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, CommonProxyService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val iconRes = applicationInfo.icon.takeIf { it != 0 }
            ?: android.R.drawable.stat_sys_upload_done

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle("Vega Proxy Active")
            .setContentText("Keeping DNS & stream proxy running in background")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .apply {
                if (contentIntent != null) setContentIntent(contentIntent)
            }
            .addAction(0, "Stop", stopIntent)
            .build()
    }
}
