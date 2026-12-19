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

private const val TAG = "ByeDpiModule"

class ByeDpiModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    init {
        CommonProxyServer.init(reactContext)
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = "ByeDpiModule"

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
        try {
            com.facebook.drawee.backends.pipeline.Fresco.getImagePipeline().clearMemoryCaches()
        } catch (_: Exception) {
            // Fresco may not be initialized yet
        }
    }

    private fun stopInternal() {
        try {
            CommonProxyService.stopByeDpiInProxyProcess(reactApplicationContext)
        } catch (e: Exception) {
            VegaLog.w(TAG, "Error stopping ByeDPI in :proxy: ${e.message}")
        } finally {
            ByeDpiRunner.stop()
            currentPort = null
            DohOkHttpFactory.instance?.byeDpiProxyPort = null
            flushConnections()
        }
    }

    @ReactMethod
    fun startByeDpi(customArgs: String?, promise: Promise) {
        CommonProxyServer.executeBackground {
            try {
                val port = try {
                    CommonProxyService.startByeDpiInProxyProcess(reactApplicationContext, customArgs)
                } catch (e: Exception) {
                    VegaLog.w(TAG, "Failed to start ByeDPI in :proxy, falling back in-process: ${e.message}")
                    ByeDpiRunner.start(reactApplicationContext, customArgs)
                }
                currentPort = port
                DohOkHttpFactory.instance?.byeDpiProxyPort = port
                flushConnections()

                val result = Arguments.createMap().apply {
                    putBoolean("running", true)
                    putInt("port", port)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                stopInternal()
                promise.reject("BYEDPI_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopByeDpi(promise: Promise) {
        CommonProxyServer.executeBackground {
            try {
                stopInternal()
                val result = Arguments.createMap().apply {
                    putBoolean("running", false)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("BYEDPI_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        CommonProxyServer.executeBackground {
            val (proxyRunning, proxyPort) = CommonProxyService.getByeDpiStatusInProxyProcess(reactApplicationContext)
            val inProcessRunning = ByeDpiRunner.isRunning()
            val running = proxyRunning || inProcessRunning
            val port = proxyPort ?: ByeDpiRunner.currentPort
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
        // playback, ByeDPI keeps running in :proxy.
        CommonProxyService.releaseByeDpiBinding(reactApplicationContext)
        ByeDpiRunner.stop()
    }

    override fun onCatalystInstanceDestroy() {
        CommonProxyService.releaseByeDpiBinding(reactApplicationContext)
        ByeDpiRunner.stop()
    }
}

class ByeDpiPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(ByeDpiModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
