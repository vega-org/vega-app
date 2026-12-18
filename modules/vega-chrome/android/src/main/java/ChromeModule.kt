package com.vega.chrome

import android.content.Context
import android.widget.LinearLayout
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.unit.dp
import com.music.bitchord.ui.components.LocalLiquidGlassEnabled
import com.music.bitchord.ui.components.lightweightLiquidGlass
import com.music.bitchord.ui.components.liquidGlassRim
import com.music.bitchord.ui.icons.BitChordIcons
import com.music.bitchord.ui.screens.RowDivider
import com.music.bitchord.ui.screens.SettingsGroup
import com.music.bitchord.ui.screens.SettingsRow
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

class ChromeModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("VegaChrome")
        View(ChromeView::class) {
            Events("onChoose")
            Prop("kind") { view: ChromeView, value: String -> view.kind = value }
            Prop("light") { view: ChromeView, value: Boolean -> view.light = value }
            Prop("labels") { view: ChromeView, value: List<String> -> view.labels = value }
            Prop("glyphs") { view: ChromeView, value: List<String> -> view.glyphs = value }
        }
    }
}

private fun glyph(name: String) = when (name) {
    "home" -> BitChordIcons.Home
    "watchlist" -> BitChordIcons.TabLibrary
    "search" -> BitChordIcons.TabSearch
    "download" -> BitChordIcons.Download
    "plus" -> BitChordIcons.Plus
    "check" -> BitChordIcons.Check
    "play" -> BitChordIcons.Play
    "performance" -> BitChordIcons.Performance
    "playback" -> Icons.Rounded.PlayCircleOutline
    "appearance" -> Icons.Rounded.Brush
    "providers" -> Icons.Rounded.Extension
    "follow" -> Icons.Rounded.NotificationsNone
    "preferences" -> Icons.Rounded.Tune
    "data" -> Icons.Rounded.Storage
    "about" -> Icons.Rounded.Info
    "subtitles" -> Icons.Rounded.Subtitles
    else -> Icons.Rounded.Settings
}

// The app controls navigation and persistence. Compose only owns presentation.
class ChromeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    override val shouldUseAndroidLayout = true
    private val onChoose by EventDispatcher()
    var kind by mutableStateOf("")
    var labels by mutableStateOf(emptyList<String>())
    var glyphs by mutableStateOf(emptyList<String>())
    var light by mutableStateOf(false)

    init {
        addView(ComposeView(context).apply {
            setContent {
                val scheme = if (light) lightColorScheme(
                    surfaceVariant = Color(0xFFF2F2F7), onBackground = Color.Black,
                    onSurfaceVariant = Color(0xFF6E6E73), outline = Color(0xFFE5E5EA)
                ) else darkColorScheme(
                    surface = Color(0xFF0D0D0F), surfaceVariant = Color(0xFF1C1C1E),
                    onBackground = Color.White, onSurfaceVariant = Color(0xFF8E8E93),
                    outline = Color(0xFF2C2C2E)
                )
                MaterialTheme(colorScheme = scheme) {
                    when (kind) {
                        "" -> Unit
                        "rows" -> SettingsGroup(topSpacing = 0.dp) {
                            labels.forEachIndexed { index, label ->
                                if (index != 0) RowDivider()
                                SettingsRow(
                                    title = label,
                                    icon = glyph(glyphs.getOrNull(index).orEmpty()),
                                    onClick = { onChoose(mapOf("index" to index)) }
                                )
                            }
                        }
                        "glass", "rim" -> CompositionLocalProvider(LocalLiquidGlassEnabled provides true) {
                            val base = Modifier.fillMaxSize()
                            Box(if (kind == "rim") base.liquidGlassRim(CircleShape)
                                else base.lightweightLiquidGlass(CircleShape, scheme.surfaceVariant))
                        }
                        else -> Icon(glyph(kind), null, Modifier.fillMaxSize(), tint = scheme.onBackground)
                    }
                }
            }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
    }
}
