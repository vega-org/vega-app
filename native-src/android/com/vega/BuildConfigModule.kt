package com.vega

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule

class BuildConfigModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    override fun getName() = "VegaBuildConfig"

    override fun getConstants(): Map<String, Any> = mapOf(
        "isPlayStore" to BuildConfig.IS_PLAYSTORE_BUILD,
        "distributionChannel" to BuildConfig.DISTRIBUTION_CHANNEL,
        "packageName" to context.packageName,
    )
}
