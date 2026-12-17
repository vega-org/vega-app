package com.vega

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.ActivityResult as PlayUpdateActivityResult
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability

class PlayUpdateModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), ActivityEventListener {
    private val appUpdateManager: AppUpdateManager by lazy {
        AppUpdateManagerFactory.create(context)
    }
    private var pendingUpdatePromise: Promise? = null

    init {
        context.addActivityEventListener(this)
    }

    override fun getName() = "VegaPlayUpdate"

    private fun createUnsupportedResult(error: String? = null) = Arguments.createMap().apply {
        putBoolean("supported", false)
        putBoolean("updateAvailable", false)
        putBoolean("inProgress", false)
        putBoolean("immediateAllowed", false)
        putBoolean("flexibleAllowed", false)
        putInt("updatePriority", 0)
        putInt("availableVersionCode", 0)
        putInt("stalenessDays", -1)
        if (error != null) {
            putString("error", error)
        }
    }

    @ReactMethod
    fun getUpdateInfo(promise: Promise) {
        if (!BuildConfig.IS_PLAYSTORE_BUILD) {
            promise.resolve(createUnsupportedResult())
            return
        }
        try {
            appUpdateManager.appUpdateInfo
                .addOnSuccessListener { info ->
                    val availability = info.updateAvailability()
                    val result = Arguments.createMap().apply {
                        putBoolean("supported", true)
                        putBoolean(
                            "updateAvailable",
                            availability == UpdateAvailability.UPDATE_AVAILABLE,
                        )
                        putBoolean(
                            "inProgress",
                            availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS,
                        )
                        putBoolean(
                            "immediateAllowed",
                            info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE),
                        )
                        putBoolean(
                            "flexibleAllowed",
                            info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE),
                        )
                        putInt("updatePriority", info.updatePriority())
                        putInt("availableVersionCode", info.availableVersionCode())
                        putInt("stalenessDays", info.clientVersionStalenessDays() ?: -1)
                    }
                    promise.resolve(result)
                }
                .addOnFailureListener { error ->
                    promise.resolve(createUnsupportedResult(error.message ?: "unavailable"))
                }
        } catch (error: Exception) {
            promise.resolve(createUnsupportedResult(error.message ?: "unavailable"))
        }
    }

    @ReactMethod
    fun startImmediateUpdate(promise: Promise) {
        if (!BuildConfig.IS_PLAYSTORE_BUILD) {
            promise.resolve("not_supported")
            return
        }
        context.runOnUiQueueThread {
            if (context.currentActivity == null) {
                promise.resolve("no_activity")
                return@runOnUiQueueThread
            }
            val reserved = synchronized(this) {
                if (pendingUpdatePromise != null) {
                    false
                } else {
                    pendingUpdatePromise = promise
                    true
                }
            }
            if (!reserved) {
                promise.resolve("busy")
                return@runOnUiQueueThread
            }
            try {
                appUpdateManager.appUpdateInfo
                    .addOnSuccessListener { info ->
                        val isCurrentOwner = synchronized(this) {
                            pendingUpdatePromise === promise
                        }
                        if (!isCurrentOwner) {
                            promise.resolve("busy")
                            return@addOnSuccessListener
                        }
                        val availability = info.updateAvailability()
                        val canRun =
                            (availability == UpdateAvailability.UPDATE_AVAILABLE &&
                                info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) ||
                                availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                        if (!canRun) {
                            synchronized(this) {
                                if (pendingUpdatePromise === promise) pendingUpdatePromise = null
                            }
                            promise.resolve("not_available")
                            return@addOnSuccessListener
                        }
                        val activeActivity = context.currentActivity
                        if (activeActivity == null) {
                            synchronized(this) {
                                if (pendingUpdatePromise === promise) pendingUpdatePromise = null
                            }
                            promise.resolve("no_activity")
                            return@addOnSuccessListener
                        }
                        try {
                            @Suppress("DEPRECATION")
                            val started = appUpdateManager.startUpdateFlowForResult(
                                info,
                                activeActivity,
                                AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build(),
                                REQUEST_IMMEDIATE_UPDATE,
                            )
                            if (!started) {
                                synchronized(this) {
                                    if (pendingUpdatePromise === promise) pendingUpdatePromise = null
                                }
                                promise.resolve("failed")
                            }
                        } catch (_: Exception) {
                            synchronized(this) {
                                if (pendingUpdatePromise === promise) pendingUpdatePromise = null
                            }
                            promise.resolve("failed")
                        }
                    }
                    .addOnFailureListener {
                        synchronized(this) {
                            if (pendingUpdatePromise === promise) pendingUpdatePromise = null
                        }
                        promise.resolve("unavailable")
                    }
            } catch (_: Exception) {
                synchronized(this) {
                    if (pendingUpdatePromise === promise) pendingUpdatePromise = null
                }
                promise.resolve("unavailable")
            }
        }
    }

    override fun onActivityResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?,
    ) {
        if (requestCode != REQUEST_IMMEDIATE_UPDATE) return
        val promise = synchronized(this) {
            val current = pendingUpdatePromise
            pendingUpdatePromise = null
            current
        } ?: return

        val outcome = when (resultCode) {
            Activity.RESULT_OK -> "ok"
            Activity.RESULT_CANCELED -> "cancelled"
            PlayUpdateActivityResult.RESULT_IN_APP_UPDATE_FAILED -> "failed"
            else -> "failed"
        }
        promise.resolve(outcome)
    }

    override fun onNewIntent(intent: Intent) {}

    override fun invalidate() {
        context.removeActivityEventListener(this)
        val pending = synchronized(this) {
            val current = pendingUpdatePromise
            pendingUpdatePromise = null
            current
        }
        pending?.resolve("cancelled")
        super.invalidate()
    }

    companion object {
        private const val REQUEST_IMMEDIATE_UPDATE = 48724
    }
}
