package com.vega

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import android.view.animation.DecelerateInterpolator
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
    var animateFocus = false
    private var lastFocused = false
    private var scaledTarget: View? = null
    private val interpolator = DecelerateInterpolator()

    init {
        isDuplicateParentStateEnabled = true
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    fun isParentFocused(): Boolean = (parent as? View)?.isFocused == true

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        lastFocused = isParentFocused()
        (parent as? View)?.animate()?.cancel()
        animate().cancel()
        alpha = if (animateFocus && !lastFocused) 0f else 1f
        applyFocus(lastFocused, animate = false)
    }

    override fun drawableStateChanged() {
        super.drawableStateChanged()
        if (isAttachedToWindow) {
            val focused = isParentFocused()
            if (focused != lastFocused) {
                lastFocused = focused
                applyFocus(focused, animate = animateFocus)
            }
        }
    }

    override fun onDetachedFromWindow() {
        animate().cancel()
        (parent as? View)?.animate()?.cancel()
        clearScale()
        lastFocused = false
        super.onDetachedFromWindow()
    }

    private fun clearScale() {
        scaledTarget?.let { target ->
            target.animate().cancel()
            target.scaleX = 1f
            target.scaleY = 1f
        }
        scaledTarget = null
    }

    fun applyFocus(focused: Boolean, animate: Boolean) {
        val target = parent as? View
        target?.animate()?.cancel()
        animate().cancel()
        if (!animate) {
            if (target != null && focused && focusScale != 1f) {
                scaledTarget = target
                target.scaleX = focusScale
                target.scaleY = focusScale
            } else {
                clearScale()
            }
            alpha = if (animateFocus && !focused) 0f else 1f
            invalidate()
            return
        }
        if (target != null) {
            val toScale = if (focused && focusScale != 1f) focusScale else 1f
            if (toScale != 1f || target.scaleX != 1f || target.scaleY != 1f) {
                scaledTarget = target
            } else {
                scaledTarget = null
            }
            target.animate()
                .scaleX(toScale)
                .scaleY(toScale)
                .setDuration(if (focused) 110L else 100L)
                .setInterpolator(interpolator)
                .withEndAction {
                    if (!focused && scaledTarget === target) {
                        scaledTarget = null
                    }
                }
                .start()
        } else {
            clearScale()
        }
        invalidate()
        animate()
            .alpha(if (focused) 1f else 0f)
            .setDuration(if (focused) 90L else 70L)
            .setInterpolator(interpolator)
            .withEndAction {
                if (!focused) invalidate()
            }
            .start()
    }

    override fun onDraw(canvas: Canvas) {
        if ((!isParentFocused() && !(animateFocus && alpha > 0.01f)) || stroke.strokeWidth <= 0f) return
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
        if (view.isAttachedToWindow) view.applyFocus(view.isParentFocused(), animate = false)
    }

    @ReactProp(name = "animateFocus", defaultBoolean = false)
    fun setAnimateFocus(view: TvFocusRing, animate: Boolean) {
        view.animateFocus = animate
        if (view.isAttachedToWindow) view.applyFocus(view.isParentFocused(), animate = false)
    }
}
