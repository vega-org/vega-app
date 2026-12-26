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

    private val pauseHandlers = ConcurrentHashMap<String, () -> Unit>()
    private val carControllers = ConcurrentHashMap.newKeySet<String>()

    @Volatile
    private var catalogChangedListener: (() -> Unit)? = null

    @Volatile
    private var pendingHandoff: VegaCarCatalogStore.CatalogItem? = null

    fun registerPauseHandler(surface: String, handler: () -> Unit) {
        pauseHandlers[surface] = handler
    }

    fun unregisterPauseHandler(surface: String, handler: () -> Unit) {
        pauseHandlers.remove(surface, handler)
    }

    fun onPlaybackStarted(activeSurface: String) {
        for ((surface, handler) in pauseHandlers) {
            if (surface == activeSurface) continue
            try {
                handler()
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

    fun setPendingHandoff(item: VegaCarCatalogStore.CatalogItem?) {
        pendingHandoff = item
    }

    fun consumePendingHandoff(): VegaCarCatalogStore.CatalogItem? {
        val item = pendingHandoff
        pendingHandoff = null
        return item
    }
}
