package com.vega

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.UIManagerHelper

class TvCursorModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val scrollToken = Any()
    private val tapToken = Any()
    private var activeDragDownTime: Long = -1L
    private var activeDragX: Float = 0f
    private var activeDragY: Float = 0f
    private var activeDragRoot: View? = null
    private var pendingTapPromise: Promise? = null
    private var pendingScrollPromise: Promise? = null
    private var padView: View? = null
    private var padViewTag: Int = -1

    override fun getName(): String = "TvCursorModule"

    private fun settlePendingTap(value: Boolean) {
        val pending = pendingTapPromise ?: return
        pendingTapPromise = null
        pending.resolve(value)
    }

    private fun rejectPendingTap(e: Throwable) {
        val pending = pendingTapPromise ?: return
        pendingTapPromise = null
        pending.reject("TV_CURSOR_TAP_ERROR", e.message, e)
    }

    private fun settlePendingScroll(value: Boolean) {
        val pending = pendingScrollPromise ?: return
        pendingScrollPromise = null
        pending.resolve(value)
    }

    private fun rejectPendingScroll(e: Throwable) {
        val pending = pendingScrollPromise ?: return
        pendingScrollPromise = null
        pending.reject("TV_CURSOR_SCROLL_ERROR", e.message, e)
    }

    private fun cancelActiveDrag() {
        if (activeDragDownTime != -1L) {
            val prevRoot = activeDragRoot
            if (prevRoot != null && prevRoot.isAttachedToWindow) {
                try {
                    val cancel = buildTouchEvent(
                        activeDragDownTime,
                        SystemClock.uptimeMillis(),
                        MotionEvent.ACTION_CANCEL,
                        activeDragX,
                        activeDragY,
                    )
                    prevRoot.dispatchTouchEvent(cancel)
                    cancel.recycle()
                } catch (_: Throwable) {
                }
            }
            activeDragDownTime = -1L
            activeDragRoot = null
        }
    }

    private fun resolveAttachedView(viewTag: Int): View? {
        return try {
            val view = UIManagerHelper.getUIManagerForReactTag(reactApplicationContext, viewTag)
                ?.resolveView(viewTag)
            if (view != null && view.isAttachedToWindow) view else null
        } catch (_: Throwable) {
            null
        }
    }

    private fun toWindowCoords(view: View, localXDp: Double, localYDp: Double): Pair<Float, Float> {
        val density = view.resources.displayMetrics.density
        val loc = IntArray(2)
        view.getLocationInWindow(loc)
        return Pair(
            loc[0] + (localXDp * density).toFloat(),
            loc[1] + (localYDp * density).toFloat(),
        )
    }

    private fun buildTouchEvent(
        downTime: Long,
        eventTime: Long,
        action: Int,
        x: Float,
        y: Float,
    ): MotionEvent {
        return MotionEvent.obtain(downTime, eventTime, action, x, y, 0).apply {
            source = InputDevice.SOURCE_TOUCHSCREEN
        }
    }

    @ReactMethod
    fun tapAt(viewTag: Int, localXDp: Double, localYDp: Double, promise: Promise) {
        mainHandler.post {
            mainHandler.removeCallbacksAndMessages(tapToken)
            settlePendingTap(false)
            pendingTapPromise = promise
            try {
                val view = resolveAttachedView(viewTag)
                if (view == null) {
                    settlePendingTap(false)
                    return@post
                }
                val root = view.rootView ?: view
                val (x, y) = toWindowCoords(view, localXDp, localYDp)
                val downTime = SystemClock.uptimeMillis()
                val down = buildTouchEvent(downTime, downTime, MotionEvent.ACTION_DOWN, x, y)
                root.dispatchTouchEvent(down)
                down.recycle()

                mainHandler.postAtTime({
                    try {
                        val attached = resolveAttachedView(viewTag)
                        val upTime = SystemClock.uptimeMillis()
                        val up = buildTouchEvent(downTime, upTime, MotionEvent.ACTION_UP, x, y)
                        (attached?.rootView ?: root).dispatchTouchEvent(up)
                        up.recycle()
                        settlePendingTap(true)
                    } catch (e: Throwable) {
                        rejectPendingTap(e)
                    }
                }, tapToken, SystemClock.uptimeMillis() + 45L)
            } catch (e: Throwable) {
                rejectPendingTap(e)
            }
        }
    }

    @ReactMethod
    fun dragScroll(
        viewTag: Int,
        localXDp: Double,
        localYDp: Double,
        deltaYDp: Double,
        promise: Promise,
    ) {
        mainHandler.post {
            mainHandler.removeCallbacksAndMessages(scrollToken)
            settlePendingScroll(false)
            pendingScrollPromise = promise
            try {
                cancelActiveDrag()

                val view = resolveAttachedView(viewTag)
                if (view == null) {
                    settlePendingScroll(false)
                    return@post
                }
                val root = view.rootView ?: view
                val density = view.resources.displayMetrics.density
                val (startX, startY) = toWindowCoords(view, localXDp, localYDp)
                // Drag opposite to scroll direction: scrolling down (deltaY > 0) drags finger up.
                val dragY = -(deltaYDp * density).toFloat()
                val downTime = SystemClock.uptimeMillis()
                activeDragDownTime = downTime
                activeDragX = startX
                activeDragY = startY
                activeDragRoot = root

                val down = buildTouchEvent(downTime, downTime, MotionEvent.ACTION_DOWN, startX, startY)
                root.dispatchTouchEvent(down)
                down.recycle()

                val steps = 5
                val stepDelayMs = 16L
                for (i in 1..steps) {
                    val fraction = i.toFloat() / steps.toFloat()
                    mainHandler.postAtTime({
                        try {
                            val attached = resolveAttachedView(viewTag)
                            val targetRoot = attached?.rootView ?: root
                            val t = SystemClock.uptimeMillis()
                            val moveY = startY + dragY * fraction
                            activeDragY = moveY
                            val move = buildTouchEvent(
                                downTime,
                                t,
                                MotionEvent.ACTION_MOVE,
                                startX,
                                moveY,
                            )
                            targetRoot.dispatchTouchEvent(move)
                            move.recycle()
                            if (i == steps) {
                                val up = buildTouchEvent(
                                    downTime,
                                    t + 8L,
                                    MotionEvent.ACTION_UP,
                                    startX,
                                    startY + dragY,
                                )
                                targetRoot.dispatchTouchEvent(up)
                                up.recycle()
                                activeDragDownTime = -1L
                                activeDragRoot = null
                                settlePendingScroll(true)
                            }
                        } catch (e: Throwable) {
                            mainHandler.removeCallbacksAndMessages(scrollToken)
                            cancelActiveDrag()
                            rejectPendingScroll(e)
                        }
                    }, scrollToken, SystemClock.uptimeMillis() + i * stepDelayMs)
                }
            } catch (e: Throwable) {
                mainHandler.removeCallbacksAndMessages(scrollToken)
                cancelActiveDrag()
                rejectPendingScroll(e)
            }
        }
    }

    @ReactMethod
    fun attachPadKeyListener(viewTag: Int, promise: Promise) {
        mainHandler.post {
            try {
                padView?.setOnKeyListener(null)
                padView = null
                padViewTag = -1

                val view = resolveAttachedView(viewTag)
                if (view == null) {
                    promise.resolve(false)
                    return@post
                }
                padView = view
                padViewTag = viewTag
                view.setOnKeyListener { _, keyCode, event ->
                    val direction = when (keyCode) {
                        KeyEvent.KEYCODE_DPAD_LEFT -> "left"
                        KeyEvent.KEYCODE_DPAD_RIGHT -> "right"
                        KeyEvent.KEYCODE_DPAD_UP -> "up"
                        KeyEvent.KEYCODE_DPAD_DOWN -> "down"
                        else -> return@setOnKeyListener false
                    }
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        val payload = Arguments.createMap().apply {
                            putString("direction", direction)
                        }
                        reactApplicationContext
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            .emit("tvCursorKey", payload)
                    }
                    true
                }
                promise.resolve(true)
            } catch (e: Throwable) {
                promise.reject("TV_CURSOR_KEY_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun detachPadKeyListener(viewTag: Int) {
        mainHandler.post {
            if (viewTag <= 0 || padViewTag == viewTag) {
                padView?.setOnKeyListener(null)
                padView = null
                padViewTag = -1
            }
        }
    }

    override fun invalidate() {
        mainHandler.removeCallbacksAndMessages(scrollToken)
        mainHandler.removeCallbacksAndMessages(tapToken)
        mainHandler.post {
            mainHandler.removeCallbacksAndMessages(scrollToken)
            mainHandler.removeCallbacksAndMessages(tapToken)
            cancelActiveDrag()
            settlePendingTap(false)
            settlePendingScroll(false)
            padView?.setOnKeyListener(null)
            padView = null
            padViewTag = -1
        }
        super.invalidate()
    }
}
