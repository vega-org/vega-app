package com.vega

import android.app.ActivityManager
import android.app.UiModeManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import com.facebook.common.memory.MemoryTrimType
import com.facebook.common.memory.MemoryTrimmable
import com.facebook.common.memory.MemoryTrimmableRegistry
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.imagepipeline.cache.MemoryCacheParams
import com.facebook.imagepipeline.core.DownsampleMode
import com.facebook.imagepipeline.core.ImagePipelineConfig
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.modules.fresco.FrescoModule
import java.util.concurrent.CopyOnWriteArraySet

object VegaFrescoConfig {
    private const val TAG = "VegaFrescoConfig"
    private const val MB = 1024 * 1024

    private val trimmables = CopyOnWriteArraySet<MemoryTrimmable>()

    val memoryTrimmableRegistry: MemoryTrimmableRegistry = object : MemoryTrimmableRegistry {
        override fun registerMemoryTrimmable(trimmable: MemoryTrimmable) {
            trimmables.add(trimmable)
        }

        override fun unregisterMemoryTrimmable(trimmable: MemoryTrimmable) {
            trimmables.remove(trimmable)
        }
    }

    fun createImagePipelineConfig(reactContext: ReactApplicationContext): ImagePipelineConfig {
        val activityManager =
            reactContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val uiModeManager =
            reactContext.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        val memoryInfo = ActivityManager.MemoryInfo()
        activityManager?.getMemoryInfo(memoryInfo)
        val totalRamMB = memoryInfo.totalMem / MB
        val isLowRam = activityManager?.isLowRamDevice == true
        val isTv = uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
        val constrained = isTv || isLowRam || totalRamMB <= 2560L

        val bitmapParams = if (constrained) {
            MemoryCacheParams(24 * MB, 96, 12 * MB, 48, 4 * MB)
        } else {
            MemoryCacheParams(48 * MB, 192, 24 * MB, 96, 8 * MB)
        }
        val encodedParams = if (constrained) {
            MemoryCacheParams(8 * MB, 128, 4 * MB, 64, 2 * MB)
        } else {
            MemoryCacheParams(16 * MB, 256, 8 * MB, 128, 4 * MB)
        }

        val config = FrescoModule.getDefaultConfigBuilder(reactContext)
            .setDownsampleMode(DownsampleMode.ALWAYS)
            .setBitmapMemoryCacheParamsSupplier { bitmapParams }
            .setEncodedMemoryCacheParamsSupplier { encodedParams }
            .setMemoryTrimmableRegistry(memoryTrimmableRegistry)
            .build()

        VegaLog.i(
            TAG,
            "Initialized bounded Fresco cache (constrained=$constrained, totalRamMB=$totalRamMB)",
        )
        return config
    }

    fun onTrimMemory(level: Int) {
        if (!Fresco.hasBeenInitialized()) return
        try {
            when {
                level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN -> {
                    Fresco.getImagePipeline().clearMemoryCaches()
                    notifyTrim(MemoryTrimType.OnAppBackgrounded)
                }
                level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL -> {
                    Fresco.getImagePipeline().clearMemoryCaches()
                    notifyTrim(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground)
                }
                level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW -> {
                    notifyTrim(MemoryTrimType.OnSystemLowMemoryWhileAppInForeground)
                }
            }
        } catch (_: Exception) {
        }
    }

    fun trimImageCaches(clearAll: Boolean) {
        if (!Fresco.hasBeenInitialized()) return
        try {
            if (clearAll) {
                Fresco.getImagePipeline().clearMemoryCaches()
                notifyTrim(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground)
            } else {
                notifyTrim(MemoryTrimType.OnSystemLowMemoryWhileAppInForeground)
            }
        } catch (_: Exception) {
        }
    }

    private fun notifyTrim(trimType: MemoryTrimType) {
        for (trimmable in trimmables) {
            try {
                trimmable.trim(trimType)
            } catch (_: Exception) {
            }
        }
    }
}

class VegaFrescoPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
        return if (name == FrescoModule.NAME) {
            FrescoModule(
                reactContext,
                true,
                VegaFrescoConfig.createImagePipelineConfig(reactContext),
            )
        } else {
            null
        }
    }

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
        return ReactModuleInfoProvider {
            mapOf(
                FrescoModule.NAME to ReactModuleInfo(
                    FrescoModule.NAME,
                    FrescoModule::class.java.name,
                    true,
                    true,
                    false,
                    true,
                ),
            )
        }
    }
}
