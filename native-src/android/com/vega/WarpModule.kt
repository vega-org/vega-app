package com.vega

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.uimanager.ViewManager

private const val TAG = "WarpModule"

class WarpModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    init {
        CommonProxyServer.init(reactContext)
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = "WarpModule"

    @Volatile
    private var currentPort: Int? = null

    private fun flushConnections() {
        try {
            DohOkHttpFactory.instance?.evictConnections()
            OkHttpClientProvider.getOkHttpClient().connectionPool.evictAll()
        } catch (e: Exception) {
            VegaLog.w(TAG, "Failed to evict connection pool: ${e.message}")
        }
        CommonProxyServer.syncWebViewProxy()
    }

    private fun stopInternal() {
        try {
            CommonProxyService.stopWarpInProxyProcess(reactApplicationContext)
        } catch (e: Exception) {
            VegaLog.w(TAG, "Error stopping WARP in :proxy: ${e.message}")
        } finally {
            WarpRunner.stop()
            currentPort = null
            DohOkHttpFactory.instance?.warpProxyPort = null
            TorrentModule.updateWarpProxyPort(null)
            flushConnections()
        }
    }

    @ReactMethod
    fun startWarp(promise: Promise) {
        CommonProxyServer.executeBackground {
            try {
                val res = try {
                    CommonProxyService.startWarpInProxyProcess(reactApplicationContext)
                } catch (e: Exception) {
                    VegaLog.w(TAG, "Failed to start WARP in :proxy, falling back in-process: ${e.message}")
                    WarpRunner.start(reactApplicationContext)
                }
                currentPort = res.port
                DohOkHttpFactory.instance?.warpProxyPort = res.port
                TorrentModule.updateWarpProxyPort(res.port)
                flushConnections()
                VegaLog.i(TAG, "WARP connected over ${res.transport} on port ${res.port}")

                val result = Arguments.createMap().apply {
                    putBoolean("running", true)
                    putInt("port", res.port)
                    putString("transport", res.transport)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                stopInternal()
                promise.reject("WARP_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopWarp(promise: Promise) {
        CommonProxyServer.executeBackground {
            try {
                stopInternal()
                val result = Arguments.createMap().apply {
                    putBoolean("running", false)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("WARP_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        CommonProxyServer.executeBackground {
            val (proxyRunning, proxyPort) = CommonProxyService.getWarpStatusInProxyProcess(reactApplicationContext)
            val inProcessRunning = WarpRunner.isRunning()
            val running = proxyRunning || inProcessRunning
            val port = proxyPort ?: WarpRunner.currentPort
            currentPort = if (running) port else null
            val result = Arguments.createMap().apply {
                putBoolean("running", running)
                port?.let { putInt("port", it) }
            }
            promise.resolve(result)
        }
    }

    override fun onHostResume() {}

    override fun onHostPause() {}

    override fun onHostDestroy() {
        // Only unbind from :proxy; if CommonProxyService is foregrounded for external
        // playback, WARP keeps running in :proxy.
        CommonProxyService.releaseWarpBinding(reactApplicationContext)
        WarpRunner.stop()
    }

    override fun onCatalystInstanceDestroy() {
        CommonProxyService.releaseWarpBinding(reactApplicationContext)
        WarpRunner.stop()
    }
}

class WarpPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(WarpModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
