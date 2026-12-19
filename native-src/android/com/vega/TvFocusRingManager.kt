package com.vega

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

// The ring is a direct child of the Pressable. Duplicate parent state lets
// Android update just the old and new targets without replacing RN's focus
// listener or registering a window-wide observer per card.
class TvFocusRing(context: ThemedReactContext) : View(context) {
    val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.WHITE
    }
    var radius = 0f
    var focusScale = 1f
    private var scaledTarget: View? = null

    init {
        isDuplicateParentStateEnabled = true
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        refreshFocus()
    }

    override fun drawableStateChanged() {
        super.drawableStateChanged()
        if (isAttachedToWindow) refreshFocus()
    }

    override fun onDetachedFromWindow() {
        clearScale()
        super.onDetachedFromWindow()
    }

    private fun clearScale() {
        scaledTarget?.let { target ->
            target.scaleX = 1f
            target.scaleY = 1f
        }
        scaledTarget = null
    }

    fun refreshFocus() {
        val target = parent as? View
        if (target != null && target.isFocused && focusScale != 1f) {
            scaledTarget = target
            target.scaleX = focusScale
            target.scaleY = focusScale
        } else {
            clearScale()
        }
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        if ((parent as? View)?.isFocused != true || stroke.strokeWidth <= 0f) return
        val inset = stroke.strokeWidth / 2f
        val r = (radius - inset).coerceAtLeast(0f)
        canvas.drawRoundRect(inset, inset, width - inset, height - inset, r, r, stroke)
    }
}

class TvFocusRingManager : SimpleViewManager<TvFocusRing>() {
    override fun getName() = "VegaTvFocusRing"
    override fun createViewInstance(context: ThemedReactContext) = TvFocusRing(context)

    @ReactProp(name = "ringColor", customType = "Color")
    fun setRingColor(view: TvFocusRing, color: Int) {
        view.stroke.color = color
        view.invalidate()
    }

    @ReactProp(name = "ringWidth")
    fun setRingWidth(view: TvFocusRing, width: Float) {
        view.stroke.strokeWidth = width.coerceAtLeast(0f) * view.resources.displayMetrics.density
        view.invalidate()
    }

    @ReactProp(name = "ringRadius")
    fun setRingRadius(view: TvFocusRing, radius: Float) {
        view.radius = radius * view.resources.displayMetrics.density
        view.invalidate()
    }

    @ReactProp(name = "focusScale", defaultFloat = 1f)
    fun setFocusScale(view: TvFocusRing, scale: Float) {
        view.focusScale = scale
        if (view.isAttachedToWindow) view.refreshFocus()
    }
}
