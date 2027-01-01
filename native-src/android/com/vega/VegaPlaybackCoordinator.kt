package com.vega

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import java.util.concurrent.ConcurrentHashMap

/**
 * Coordinates mutually exclusive playback across phone video, casting, and
 * Android Auto / AAOS audio-only playback, and tracks car connectivity.
 */
object VegaPlaybackCoordinator {
    const val SURFACE_CAR_AUDIO = "car_audio"
    const val SURFACE_CAST = "cast"
    const val SURFACE_PHONE_VIDEO = "phone_video"

    data class PendingHandoff(
        val item: VegaCarCatalogStore.CatalogItem,
        val onResult: ((Boolean) -> Unit)? = null,
    )

    private val pauseHandlers = ConcurrentHashMap<String, (String) -> Unit>()
    private val carControllers = ConcurrentHashMap.newKeySet<String>()
    private val pendingHandoffLock = Any()

    @Volatile
    private var catalogChangedListener: (() -> Unit)? = null

    private var pendingHandoff: PendingHandoff? = null

    @Volatile
    private var carAudioPauseAndFlushHandler: ((() -> Unit) -> Unit)? = null

    @Volatile
    private var carAudioHandoffHandler: ((VegaCarCatalogStore.CatalogItem, (Boolean) -> Unit) -> Unit)? = null

    fun registerPauseHandler(surface: String, handler: (String) -> Unit) {
        pauseHandlers[surface] = handler
    }

    fun unregisterPauseHandler(surface: String, handler: (String) -> Unit) {
        pauseHandlers.remove(surface, handler)
    }

    fun onPlaybackStarted(activeSurface: String) {
        for ((surface, handler) in pauseHandlers) {
            if (surface == activeSurface) continue
            try {
                handler(activeSurface)
            } catch (error: Exception) {
                VegaLog.w("VegaPlaybackCoordinator", "Pause handler failed for $surface: ${error.message}")
            }
        }
    }

    fun setCarControllerConnected(key: String, connected: Boolean) {
        if (connected) {
            carControllers.add(key)
        } else {
            carControllers.remove(key)
        }
    }

    fun clearCarControllers() {
        carControllers.clear()
    }

    fun isCarControllerConnected(): Boolean = carControllers.isNotEmpty()

    fun isCarEnvironment(context: Context): Boolean {
        if (isCarControllerConnected()) return true
        return try {
            val uiModeManager = context.applicationContext.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
            uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_CAR
        } catch (_: Exception) {
            false
        }
    }

    fun setCatalogChangedListener(listener: (() -> Unit)?) {
        catalogChangedListener = listener
    }

    fun notifyCatalogChanged() {
        try {
            catalogChangedListener?.invoke()
        } catch (error: Exception) {
            VegaLog.w("VegaPlaybackCoordinator", "Catalog listener failed: ${error.message}")
        }
    }

    fun setCarAudioPauseAndFlushHandler(handler: ((() -> Unit) -> Unit)?) {
        carAudioPauseAndFlushHandler = handler
    }

    fun pauseCarAudioAndFlush(onComplete: () -> Unit) {
        val handler = carAudioPauseAndFlushHandler
        if (handler == null) {
            onComplete()
            return
        }
        try {
            handler(onComplete)
        } catch (error: Exception) {
            VegaLog.w("VegaPlaybackCoordinator", "Car audio flush failed: ${error.message}")
            onComplete()
        }
    }

    fun setCarAudioHandoffHandler(
        handler: ((VegaCarCatalogStore.CatalogItem, (Boolean) -> Unit) -> Unit)?,
    ) {
        carAudioHandoffHandler = handler
    }

    fun dispatchHandoffIfRunning(
        item: VegaCarCatalogStore.CatalogItem,
        onComplete: (Boolean) -> Unit,
    ): Boolean {
        val handler = carAudioHandoffHandler ?: return false
        return try {
            handler(item, onComplete)
            true
        } catch (error: Exception) {
            VegaLog.w("VegaPlaybackCoordinator", "Direct car audio handoff failed: ${error.message}")
            false
        }
    }

    fun setPendingHandoff(
        item: VegaCarCatalogStore.CatalogItem?,
        onResult: ((Boolean) -> Unit)? = null,
    ) {
        val previous = synchronized(pendingHandoffLock) {
            val prev = pendingHandoff
            pendingHandoff = item?.let { PendingHandoff(it, onResult) }
            prev
        }
        previous?.onResult?.invoke(false)
    }

    fun consumePendingHandoff(): PendingHandoff? = synchronized(pendingHandoffLock) {
        val current = pendingHandoff
        pendingHandoff = null
        current
    }
}
