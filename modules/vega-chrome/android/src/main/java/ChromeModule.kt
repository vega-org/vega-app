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
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import com.music.bitchord.ui.components.LocalAppBackdrop
import com.music.bitchord.ui.components.liquidGlass
import com.music.bitchord.ui.components.LocalLiquidGlassEnabled
import com.music.bitchord.ui.components.lightweightLiquidGlass
import com.music.bitchord.ui.components.liquidGlassRim
import com.music.bitchord.ui.icons.BitChordIcons
import com.music.bitchord.ui.icons.SfIcons
import com.music.bitchord.ui.components.IosSwitch
import com.music.bitchord.ui.screens.RowDivider
import com.music.bitchord.ui.screens.SettingsGroup
import com.music.bitchord.ui.screens.SettingsRow
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

private val DarkColors = darkColorScheme(
    primary = Color.White,
    onPrimary = Color.Black,
    background = Color.Black,
    onBackground = Color.White,
    surface = Color(0xFF0D0D0F),
    onSurface = Color.White,
    surfaceVariant = Color(0xFF1C1C1E),
    onSurfaceVariant = Color(0xFF8E8E93),
    outline = Color(0xFF2C2C2E),
)

private val LightColors = lightColorScheme(
    primary = Color.Black,
    onPrimary = Color.White,
    background = Color.White,
    onBackground = Color.Black,
    surface = Color(0xFFF7F7F9),
    onSurface = Color.Black,
    surfaceVariant = Color(0xFFF2F2F7),
    onSurfaceVariant = Color(0xFF6E6E73),
    outline = Color(0xFFE5E5EA),
)

private val BitChordTypography = Typography(
    displayLarge = TextStyle(fontWeight = FontWeight.W800, fontSize = 34.sp, letterSpacing = (-0.8).sp),
    headlineLarge = TextStyle(fontWeight = FontWeight.W800, fontSize = 30.sp, letterSpacing = (-0.7).sp),
    headlineMedium = TextStyle(fontWeight = FontWeight.W700, fontSize = 22.sp, letterSpacing = (-0.4).sp),
    titleLarge = TextStyle(fontWeight = FontWeight.W700, fontSize = 20.sp, letterSpacing = (-0.3).sp),
    titleMedium = TextStyle(fontWeight = FontWeight.W600, fontSize = 16.sp, letterSpacing = (-0.2).sp),
    bodyLarge = TextStyle(fontWeight = FontWeight.W400, fontSize = 16.sp),
    bodyMedium = TextStyle(fontWeight = FontWeight.W400, fontSize = 14.sp),
    labelMedium = TextStyle(fontWeight = FontWeight.W600, fontSize = 12.sp),
    labelSmall = TextStyle(fontWeight = FontWeight.W600, fontSize = 11.sp),
)

class ChromeModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("VegaChrome")
        View(ChromeView::class) {
            Events("onChoose")
            Prop("kind") { view: ChromeView, value: String -> view.kind = value }
            Prop("targetTag") { view: ChromeView, value: Int -> view.targetTag = value }
            Prop("checked") { view: ChromeView, value: Boolean -> view.checked = value }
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
    "chevron-left" -> SfIcons.ArrowBack
    "download" -> SfIcons.Download
    "downloadSetting" -> SfIcons.Download
    "plus" -> BitChordIcons.Plus
    "check" -> BitChordIcons.Check
    "play" -> BitChordIcons.Play
    "performance" -> BitChordIcons.Performance
    "playback" -> SfIcons.PlayCircle
    "appearance" -> SfIcons.Appearance
    "providers" -> SfIcons.Extension
    "follow" -> SfIcons.Star
    "preferences" -> SfIcons.Video
    "data" -> SfIcons.Storage
    "about" -> SfIcons.Info
    "subtitles" -> SfIcons.Translate
    else -> Icons.Rounded.Settings
}

// The app controls navigation and persistence. Compose only owns presentation.
class ChromeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    override val shouldUseAndroidLayout = true
    private val onChoose by EventDispatcher()
    var kind by mutableStateOf("")
    var labels by mutableStateOf(emptyList<String>())
    var glyphs by mutableStateOf(emptyList<String>())
    var targetTag by mutableStateOf(0)
    var checked by mutableStateOf(false)
    var light by mutableStateOf(false)

    // Fabric may premeasure a new screen or recycle it before Android attaches
    // its window. Compose needs the window's recomposer to measure children.
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        if (!isAttachedToWindow) {
            setMeasuredDimension(
                android.view.View.MeasureSpec.getSize(widthMeasureSpec),
                android.view.View.MeasureSpec.getSize(heightMeasureSpec)
            )
            return
        }
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        requestLayout()
    }

    init {
        addView(ComposeView(context).apply {
            setContent {
                val scheme = if (light) LightColors else DarkColors
                MaterialTheme(colorScheme = scheme, typography = BitChordTypography) {
                    when (kind) {
                        // The full VEGA row owns input, haptics and accessibility.
                        "switch" -> Box(Modifier.fillMaxSize(), contentAlignment = androidx.compose.ui.Alignment.Center) {
                            IosSwitch(checked = checked, onCheckedChange = null)
                        }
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
                            when {
                                kind == "rim" -> Box(base.liquidGlassRim(CircleShape))
                                targetTag > 0 && android.os.Build.VERSION.SDK_INT >= 31 -> {
                                    val layer = remember(targetTag) { VegaBackdrop(this@ChromeView, targetTag) }
                                    CompositionLocalProvider(LocalAppBackdrop provides layer) {
                                        Box(base.liquidGlass(CircleShape))
                                    }
                                }
                                else -> Box(base.lightweightLiquidGlass(CircleShape, scheme.surfaceVariant))
                            }
                        }
                        else -> Icon(glyph(kind), null, Modifier.fillMaxSize(), tint = scheme.onBackground)
                    }
                }
            }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
    }
}
