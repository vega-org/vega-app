package com.vega

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * React Native bridge for headless Android Auto / AAOS catalog synchronization,
 * resume-progress drain, playback coordination, and parked-to-driving audio handoff.
 */
class VegaCarCatalogModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    private val ioExecutor = Executors.newSingleThreadExecutor()

    @Volatile
    private var listenerCount = 0

    private val phonePauseHandler: (String) -> Unit = { activeSurface ->
        if (listenerCount > 0 && context.hasActiveReactInstance()) {
            try {
                context
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("onVegaCarPausePhonePlayer", activeSurface)
            } catch (error: Exception) {
                VegaLog.w("VegaCarCatalogModule", "Failed to emit pause event: ${error.message}")
            }
        }
    }

    init {
        VegaPlaybackCoordinator.registerPauseHandler(
            VegaPlaybackCoordinator.SURFACE_PHONE_VIDEO,
            phonePauseHandler,
        )
    }

    override fun getName(): String = "VegaCarCatalog"

    @ReactMethod
    fun addListener(eventName: String) {
        listenerCount++
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        listenerCount = (listenerCount - count).coerceAtLeast(0)
    }

    @ReactMethod
    fun syncCatalog(json: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val count = VegaCarCatalogStore.saveCatalog(context, json)
                VegaPlaybackCoordinator.notifyCatalogChanged()
                promise.resolve(count)
            } catch (error: Exception) {
                promise.reject("CAR_CATALOG_SYNC_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun drainProgressUpdates(promise: Promise) {
        ioExecutor.execute {
            try {
                promise.resolve(VegaCarCatalogStore.drainProgressUpdates(context))
            } catch (error: Exception) {
                promise.reject("CAR_PROGRESS_DRAIN_FAILED", error.message, error)
            }
        }
    }

    @ReactMethod
    fun setContinueAudioWhileDriving(enabled: Boolean, promise: Promise) {
        try {
            VegaCarCatalogStore.setContinueAudioWhileDriving(context, enabled)
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("CAR_PREF_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun isCarConnected(promise: Promise) {
        promise.resolve(VegaPlaybackCoordinator.isCarEnvironment(context))
    }

    @ReactMethod
    fun notifyPhonePlaybackStarted(promise: Promise) {
        VegaPlaybackCoordinator.onPlaybackStarted(VegaPlaybackCoordinator.SURFACE_PHONE_VIDEO)
        val resolved = AtomicBoolean(false)
        VegaPlaybackCoordinator.pauseCarAudioAndFlush {
            if (resolved.compareAndSet(false, true)) {
                promise.resolve(null)
            }
        }
    }

    @ReactMethod
    fun handoffActivePlayback(itemJson: String, promise: Promise) {
        try {
            if (!VegaCarCatalogStore.isContinueAudioWhileDrivingEnabled(context) ||
                !VegaPlaybackCoordinator.isCarEnvironment(context)
            ) {
                promise.resolve(false)
                return
            }
            val item = VegaCarCatalogStore.parseSingleItem(itemJson)
            if (item == null) {
                promise.resolve(false)
                return
            }
            if (VegaPlaybackCoordinator.isCarControllerConnected()) {
                val resolved = AtomicBoolean(false)
                val dispatched = VegaPlaybackCoordinator.dispatchHandoffIfRunning(item) { handled ->
                    if (resolved.compareAndSet(false, true)) {
                        promise.resolve(handled)
                    }
                }
                if (dispatched) {
                    return
                }
            }
            VegaPlaybackCoordinator.setPendingHandoff(item)
            val intent = Intent(context, VegaCarMediaService::class.java).apply {
                action = VegaCarMediaService.ACTION_HANDOFF
            }
            ContextCompat.startForegroundService(context, intent)
            promise.resolve(true)
        } catch (error: Exception) {
            VegaPlaybackCoordinator.setPendingHandoff(null)
            VegaLog.w("VegaCarCatalogModule", "Car audio handoff skipped: ${error.message}")
            promise.resolve(false)
        }
    }

    override fun invalidate() {
        VegaPlaybackCoordinator.unregisterPauseHandler(
            VegaPlaybackCoordinator.SURFACE_PHONE_VIDEO,
            phonePauseHandler,
        )
        ioExecutor.shutdown()
        super.invalidate()
    }
}
