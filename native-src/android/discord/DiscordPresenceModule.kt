package com.vega

import android.os.Handler
import android.os.Looper
import android.util.Log
import com.discord.socialsdk.DiscordSocialSdkInit
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

/**
 * Discord Rich Presence over direct RPC (Social SDK 1.10+). Uses the Discord app
 * signed in on this device, so Vega never asks the user to link an account.
 */
class DiscordPresenceModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val handler = Handler(Looper.getMainLooper())
    private var pumping = false
    private val stopPump = Runnable { pumping = false }
    private val pump = object : Runnable {
        override fun run() {
            if (!pumping) return
            try {
                nativeRunCallbacks()
            } catch (error: Throwable) {
                Log.w(TAG, "RunCallbacks failed", error)
            }
            handler.postDelayed(this, PUMP_INTERVAL_MS)
        }
    }

    override fun getName() = "VegaDiscordPresence"

    private fun ensureLoaded(): Boolean {
        if (loaded) return true
        return try {
            val activity = reactContext.currentActivity ?: return false
            DiscordSocialSdkInit.setEngineActivity(activity)
            System.loadLibrary("vegadiscord")
            loaded = true
            true
        } catch (error: Throwable) {
            Log.w(TAG, "Discord Social SDK unavailable", error)
            false
        }
    }

    private fun startPump() {
        handler.removeCallbacks(stopPump)
        if (pumping) return
        pumping = true
        handler.post(pump)
    }

    @ReactMethod
    fun isAvailable(promise: Promise) {
        promise.resolve(true)
    }

    @ReactMethod
    fun setActivity(data: ReadableMap, promise: Promise) {
        handler.post {
            try {
                if (!ensureLoaded()) {
                    promise.resolve(false)
                    return@post
                }
                fun text(key: String) = if (data.hasKey(key) && !data.isNull(key)) data.getString(key) else null
                fun seconds(key: String) = if (data.hasKey(key) && !data.isNull(key)) data.getDouble(key).toLong() else 0L
                nativeSetActivity(
                    APPLICATION_ID,
                    text("details"),
                    text("state"),
                    text("largeImage"),
                    text("largeText"),
                    text("smallImage"),
                    text("smallText"),
                    text("buttonLabel"),
                    text("buttonUrl"),
                    seconds("startSeconds"),
                    seconds("endSeconds"),
                )
                startPump()
                promise.resolve(true)
            } catch (error: Throwable) {
                promise.reject("discord_presence", error)
            }
        }
    }

    @ReactMethod
    fun clearActivity(promise: Promise) {
        handler.post {
            try {
                if (loaded) nativeClearActivity()
                // Keep pumping briefly so the clear request reaches Discord.
                handler.removeCallbacks(stopPump)
                handler.postDelayed(stopPump, 3_000)
                promise.resolve(true)
            } catch (error: Throwable) {
                promise.reject("discord_presence", error)
            }
        }
    }

    override fun invalidate() {
        pumping = false
        handler.removeCallbacksAndMessages(null)
        super.invalidate()
    }

    companion object {
        private const val TAG = "VegaDiscord"
        private const val PUMP_INTERVAL_MS = 500L
        private const val APPLICATION_ID = 1583006561654022216L
        @Volatile private var loaded = false

        @JvmStatic external fun nativeSetActivity(
            applicationId: Long,
            details: String?,
            state: String?,
            largeImage: String?,
            largeText: String?,
            smallImage: String?,
            smallText: String?,
            buttonLabel: String?,
            buttonUrl: String?,
            startSeconds: Long,
            endSeconds: Long,
        )
        @JvmStatic external fun nativeClearActivity()
        @JvmStatic external fun nativeRunCallbacks()
    }
}
