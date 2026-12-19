package com.vega.chrome

import android.view.View
import android.view.ViewGroup
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.unit.Density
import com.music.bitchord.ui.components.backdrop.Backdrop
import eightbitlab.com.blurview.VegaLayer

internal class VegaBackdrop(private val owner: View, private val tag: Int) : Backdrop {
    override val isCoordinatesDependent = true

    override fun DrawScope.drawBackdrop(
        density: Density,
        coordinates: LayoutCoordinates?,
        layerBlock: (GraphicsLayerScope.() -> Unit)?
    ) {
        if (android.os.Build.VERSION.SDK_INT < 31 || coordinates?.isAttached != true) return
        val target = owner.rootView.findViewById<ViewGroup>(tag) ?: return
        val offset = coordinates.positionInWindow()
        VegaLayer.draw(drawContext.canvas.nativeCanvas, target, offset.x, offset.y)
    }
}
