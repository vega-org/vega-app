package com.music.bitchord.data.settings

import kotlinx.coroutines.flow.MutableStateFlow

// VEGA mounts the live surface only when blur is enabled.
internal object AppSettings {
    val reduceDynamicBlur = MutableStateFlow(false)
    val glassPerformance = MutableStateFlow(false)
}
