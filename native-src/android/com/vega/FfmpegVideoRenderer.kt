package com.vega

import android.os.Handler
import android.view.Surface
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.CryptoConfig
import androidx.media3.decoder.VideoDecoderOutputBuffer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.video.DecoderVideoRenderer
import androidx.media3.exoplayer.video.VideoRendererEventListener

@OptIn(UnstableApi::class)
@UnstableApi
class FfmpegVideoRenderer(
    private val nativeLibDir: String,
    allowedVideoJoiningTimeMs: Long,
    eventHandler: Handler?,
    eventListener: VideoRendererEventListener?,
    maxDroppedFramesToNotify: Int,
) : DecoderVideoRenderer(allowedVideoJoiningTimeMs, eventHandler, eventListener, maxDroppedFramesToNotify) {

    private var nativeRendererHandle: Long = 0L
    private var activeDecoder: FfmpegVideoDecoder? = null
    private var colorMatrix = 0
    private var fullRange = false
    private var outputMode: Int = C.VIDEO_OUTPUT_MODE_SURFACE_YUV
    private var playbackSpeed = 1f

    override fun getName(): String = "FfmpegVideoRenderer"

    override fun supportsFormat(format: Format): Int {
        val mime = format.sampleMimeType ?: return RendererCapabilities.create(C.FORMAT_UNSUPPORTED_TYPE)
        if (!MimeTypes.isVideo(mime)) return RendererCapabilities.create(C.FORMAT_UNSUPPORTED_TYPE)
        if (format.drmInitData != null) return RendererCapabilities.create(C.FORMAT_UNSUPPORTED_DRM)
        if (!FfmpegVideoDecoder.isFormatSupported(nativeLibDir, format)) {
            return RendererCapabilities.create(C.FORMAT_UNSUPPORTED_SUBTYPE)
        }
        return RendererCapabilities.create(
            C.FORMAT_HANDLED,
            RendererCapabilities.ADAPTIVE_SEAMLESS,
            RendererCapabilities.TUNNELING_NOT_SUPPORTED,
        )
    }

    override fun createDecoder(format: Format, cryptoConfig: CryptoConfig?): FfmpegVideoDecoder {
        // Pass stream metadata through Media3 rather than depending on private AVFrame offsets.
        colorMatrix = when (format.colorInfo?.colorSpace) {
            C.COLOR_SPACE_BT601 -> 601
            C.COLOR_SPACE_BT709 -> 709
            C.COLOR_SPACE_BT2020 -> 2020
            else -> 0
        }
        fullRange = format.colorInfo?.colorRange == C.COLOR_RANGE_FULL
        return FfmpegVideoDecoder(nativeLibDir, format).also {
            it.outputMode = outputMode
            activeDecoder = it
        }
    }

    override fun setDecoderOutputMode(outputMode: Int) {
        this.outputMode = outputMode
        activeDecoder?.outputMode = outputMode
    }

    override fun setPlaybackSpeed(currentPlaybackSpeed: Float, targetPlaybackSpeed: Float) {
        playbackSpeed = currentPlaybackSpeed
    }

    override fun shouldDropOutputBuffer(earlyUs: Long, elapsedRealtimeUs: Long): Boolean {
        // Media3 1.8 reports media time here. At 2x, 30 ms late is only 15 ms
        // on the playback clock. Use wall time for both dropping and catch-up.
        val playoutEarlyUs = (earlyUs / playbackSpeed.toDouble()).toLong()
        activeDecoder?.let { decoder ->
            // Dropping an already decoded frame saves only the upload. When
            // further behind, let FFmpeg skip disposable frames until caught up.
            if (playoutEarlyUs < -50_000) decoder.skipNonReferenceFrames = true
            else if (playoutEarlyUs >= -10_000) decoder.skipNonReferenceFrames = false
        }
        return super.shouldDropOutputBuffer(playoutEarlyUs, elapsedRealtimeUs)
    }

    override fun flushDecoder() {
        activeDecoder?.skipNonReferenceFrames = false
        super.flushDecoder()
    }

    override fun onStopped() {
        activeDecoder?.skipNonReferenceFrames = false
        super.onStopped()
    }

    override fun renderOutputBufferToSurface(
        outputBuffer: VideoDecoderOutputBuffer,
        surface: Surface,
    ) {
        try {
            FfmpegVideoDecoder.ensureNativeLoaded()
            if (nativeRendererHandle == 0L) {
                nativeRendererHandle = FfmpegVideoDecoder.nativeCreateRenderer()
            }
            if (nativeRendererHandle == 0L ||
                !FfmpegVideoDecoder.nativeRenderFrame(
                    nativeRendererHandle,
                    outputBuffer.decoderPrivate,
                    surface,
                    colorMatrix,
                    fullRange,
                )
            ) {
                throw FfmpegVideoDecoderException("Failed to render FFmpeg frame to surface")
            }
        } finally {
            outputBuffer.release()
        }
    }

    override fun handleMessage(messageType: Int, message: Any?) {
        super.handleMessage(messageType, message)
        if (messageType == Renderer.MSG_SET_VIDEO_OUTPUT && message !is Surface && nativeRendererHandle != 0L) {
            FfmpegVideoDecoder.nativeDetachSurface(nativeRendererHandle)
        }
    }

    override fun onDisabled() {
        activeDecoder = null
        val handle = nativeRendererHandle
        if (handle != 0L) {
            nativeRendererHandle = 0L
            FfmpegVideoDecoder.nativeDestroyRenderer(handle)
        }
        super.onDisabled()
    }
}
