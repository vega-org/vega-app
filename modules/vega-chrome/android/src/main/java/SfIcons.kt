package com.music.bitchord.ui.icons

import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.VectorGroup
import androidx.compose.ui.graphics.vector.VectorPath
import androidx.compose.ui.unit.dp
import com.composables.sfsymbols.SfSymbols
import com.composables.sfsymbols.monochrome.SFArrowDownCircle
import com.composables.sfsymbols.monochrome.SFCharacterBubble
import com.composables.sfsymbols.monochrome.SFChevronBackward
import com.composables.sfsymbols.monochrome.SFChevronRight
import com.composables.sfsymbols.monochrome.SFInfoCircle
import com.composables.sfsymbols.monochrome.SFInternaldrive
import com.composables.sfsymbols.monochrome.SFPaintbrushPointed
import com.composables.sfsymbols.monochrome.SFPlayCircle
import com.composables.sfsymbols.monochrome.SFPuzzlepieceExtension
import com.composables.sfsymbols.monochrome.SFStar
import com.composables.sfsymbols.monochrome.SFVideo

object SfIcons {
    val Appearance: ImageVector by lazy { bold(SfSymbols.Monochrome.SFPaintbrushPointed) }
    val ArrowBack: ImageVector by lazy { bold(SfSymbols.Monochrome.SFChevronBackward) }
    val ChevronRight: ImageVector by lazy { bold(SfSymbols.Monochrome.SFChevronRight) }
    val Download: ImageVector by lazy { bold(SfSymbols.Monochrome.SFArrowDownCircle) }
    val Extension: ImageVector by lazy { bold(SfSymbols.Monochrome.SFPuzzlepieceExtension) }
    val PlayCircle: ImageVector by lazy { bold(SfSymbols.Monochrome.SFPlayCircle) }
    val Storage: ImageVector by lazy { bold(SfSymbols.Monochrome.SFInternaldrive) }
    val Translate: ImageVector by lazy { bold(SfSymbols.Monochrome.SFCharacterBubble) }
    val Info: ImageVector by lazy { bold(SfSymbols.Monochrome.SFInfoCircle) }
    val Star: ImageVector by lazy { bold(SfSymbols.Monochrome.SFStar) }
    val Video: ImageVector by lazy { bold(SfSymbols.Monochrome.SFVideo) }
    /** Added to every line, in the symbols' own units: Regular's ~1.7 to Bold's ~2.6. */
    internal const val BOLD_STROKE = 0.9f

    /**
     * The port cuts every symbol to its own bounds, so drawn as it comes each one
     * is stretched to fill whatever box it is given: a square gear fills it, a wide
     * two-person glyph shrinks to fit its width, and a row of them reads as a jumble
     * of sizes. Apple sets them all at one point size instead. So does this: every
     * symbol goes onto one square canvas of [CANVAS] units, at the units it was
     * drawn in, centred — only one too large for the canvas is scaled to fit.
     */
    internal const val CANVAS = 31f

    /** A [width]×[height] drawing, in symbol units, centred on the shared canvas. */
    internal inline fun canvas(
        name: String,
        width: Float,
        height: Float,
        autoMirror: Boolean = false,
        content: ImageVector.Builder.() -> Unit,
    ): ImageVector {
        val fit = minOf(1f, CANVAS / width, CANVAS / height)
        return ImageVector.Builder(
            name = name,
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = CANVAS,
            viewportHeight = CANVAS,
            autoMirror = autoMirror,
        ).apply {
            addGroup(
                translationX = (CANVAS - width * fit) / 2f,
                translationY = (CANVAS - height * fit) / 2f,
                scaleX = fit,
                scaleY = fit,
            )
            content()
            clearGroup()
        }.build()
    }

    /** Grown by half the stroke on every side, which the added line reaches into. */
    private fun bold(regular: ImageVector): ImageVector {
        val pad = BOLD_STROKE / 2f
        return canvas(
            name = regular.name + ".bold",
            width = regular.viewportWidth + pad * 2f,
            height = regular.viewportHeight + pad * 2f,
            autoMirror = regular.autoMirror,
        ) {
            addGroup(translationX = pad, translationY = pad)
            copyInto(this, regular.root)
            clearGroup()
        }
    }

    /**
     * Adds every node of [group] to [builder], each fully opaque and traced with
     * [extraStroke] more line — Bold's by default. Give it Apple's own Regular
     * vectors: a symbol already made bold here would be thickened twice.
     */
    internal fun copyInto(builder: ImageVector.Builder, group: VectorGroup, extraStroke: Float = BOLD_STROKE) {
        for (node in group) {
            when (node) {
                is VectorGroup -> {
                    builder.addGroup(
                        name = node.name,
                        rotate = node.rotation,
                        pivotX = node.pivotX,
                        pivotY = node.pivotY,
                        scaleX = node.scaleX,
                        scaleY = node.scaleY,
                        translationX = node.translationX,
                        translationY = node.translationY,
                        clipPathData = node.clipPathData,
                    )
                    copyInto(builder, node, extraStroke)
                    builder.clearGroup()
                }
                is VectorPath -> builder.addPath(
                    pathData = node.pathData,
                    pathFillType = node.pathFillType,
                    name = node.name,
                    fill = node.fill,
                    fillAlpha = 1f,
                    // A filled shape's outline traced in its own colour: every
                    // line grows by the stroke's width, half on each side.
                    stroke = node.stroke ?: node.fill,
                    strokeAlpha = 1f,
                    strokeLineWidth = node.strokeLineWidth + extraStroke,
                    strokeLineCap = node.strokeLineCap,
                    strokeLineJoin = StrokeJoin.Round,
                    strokeLineMiter = node.strokeLineMiter,
                )
            }
        }
    }
}
