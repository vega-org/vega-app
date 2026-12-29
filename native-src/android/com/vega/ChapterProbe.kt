package com.vega

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import com.arthenica.ffmpegkit.FFmpegKitConfig
import com.arthenica.ffmpegkit.FFprobeKit
import com.arthenica.ffmpegkit.ReturnCode
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableArray
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

internal class ChapterProbe(
    private val context: Context,
    client: () -> OkHttpClient
) {
    companion object {
        private const val SAMPLE_BYTES = 1024 * 1024
        private const val HTTP_TIMEOUT_MS = 3000L
        private const val PROBE_TIMEOUT_MS = 5000L
        private val PREFIX_RANGE = Regex("bytes 0-([0-9]+)/(?:[0-9]+|\\*)", RegexOption.IGNORE_CASE)
    }

    private class Probe(val id: String, val promise: Promise) {
        @Volatile var cancelled = false
        @Volatile var call: Call? = null
        var job: Future<*>? = null
        lateinit var timeout: Runnable
    }

    private val worker = Executors.newSingleThreadExecutor()
    private val handler = Handler(Looper.getMainLooper())
    private val httpClient by lazy {
        client().newBuilder()
            .callTimeout(HTTP_TIMEOUT_MS, TimeUnit.MILLISECONDS)
            .followRedirects(false)
            .retryOnConnectionFailure(false)
            .build()
    }
    private var current: Probe? = null
    private var closed = false

    @Synchronized
    fun read(id: String, url: String, headers: Map<String, Any?>, promise: Promise) {
        if (closed) {
            promise.resolve(Arguments.createArray())
            return
        }
        current?.let(::cancelProbe)
        val probe = Probe(id, promise)
        probe.timeout = Runnable { cancel(id) }
        current = probe
        handler.postDelayed(probe.timeout, PROBE_TIMEOUT_MS)
        probe.job = worker.submit {
            val chapters = try {
                readChapters(probe, url, headers)
            } catch (_: Exception) {
                null
            }
            finish(probe, chapters)
        }
    }

    @Synchronized
    fun cancel(id: String) {
        current?.takeIf { it.id == id }?.let(::cancelProbe)
    }

    @Synchronized
    fun close() {
        closed = true
        current?.let(::cancelProbe)
        worker.shutdownNow()
    }

    private fun cancelProbe(probe: Probe) {
        current = null
        probe.cancelled = true
        handler.removeCallbacks(probe.timeout)
        probe.job?.cancel(false)
        probe.call?.cancel()
        probe.promise.resolve(Arguments.createArray())
    }

    @Synchronized
    private fun finish(probe: Probe, chapters: WritableArray?) {
        if (current !== probe) return
        current = null
        handler.removeCallbacks(probe.timeout)
        probe.promise.resolve(chapters ?: Arguments.createArray())
    }

    private fun readChapters(
        probe: Probe,
        url: String,
        headers: Map<String, Any?>
    ): WritableArray? {
        if (probe.cancelled) return null
        val uri = Uri.parse(url)
        val online = uri.scheme == "http" || uri.scheme == "https"
        val sample = if (online) File.createTempFile("chapter-probe-", ".sample", context.cacheDir) else null
        try {
            val input = when {
                sample != null -> {
                    if (!readSample(probe, url, headers, sample)) return null
                    sample.absolutePath
                }
                uri.scheme == "content" -> FFmpegKitConfig.getSafParameterForRead(context, uri)
                uri.scheme == "file" || url.startsWith("/") -> url
                else -> return null
            }
            val args = mutableListOf(
                "-v", "quiet", "-print_format", "json", "-show_chapters",
                "-nofind_stream_info", "-protocol_whitelist", "file,saf"
            )
            if (online) args.addAll(listOf("-format_whitelist", "mov,matroska,webm"))
            args.addAll(listOf("-i", input))
            if (probe.cancelled) return null
            // FFprobe receives only local input. Cancelling the HTTP call never depends
            // on FFprobe's parser finishing.
            val session = FFprobeKit.executeWithArguments(args.toTypedArray())
            if (probe.cancelled || !ReturnCode.isSuccess(session.returnCode)) return null
            val chapters = JSONObject(session.getAllLogsAsString(500)).optJSONArray("chapters") ?: return null
            return Arguments.createArray().apply {
                for (index in 0 until chapters.length()) {
                    val chapter = chapters.optJSONObject(index) ?: continue
                    val time = chapter.optDouble("start_time")
                    if (!time.isFinite()) continue
                    pushMap(Arguments.createMap().apply {
                        putDouble("start", time)
                        putString("title", chapter.optJSONObject("tags")?.optString("title"))
                    })
                }
            }
        } finally {
            sample?.delete()
        }
    }

    private fun readSample(
        probe: Probe,
        url: String,
        headers: Map<String, Any?>,
        sample: File
    ): Boolean {
        val request = Request.Builder().url(url)
        for ((name, value) in headers) {
            if (value is String) {
                try {
                    request.header(name, value)
                } catch (_: IllegalArgumentException) {}
            }
        }
        request.header("Accept-Encoding", "identity")
        request.header("Range", "bytes=0-${SAMPLE_BYTES - 1}")
        val call = httpClient.newCall(request.build())
        probe.call = call
        try {
            if (probe.cancelled) return false
            return call.execute().use { response ->
                val body = response.body ?: return@use false
                val prefixEnd = PREFIX_RANGE.matchEntire(response.header("Content-Range").orEmpty())
                    ?.groupValues?.get(1)?.toLongOrNull()
                val hasPrefix = response.code == 206 && prefixEnd != null && prefixEnd < SAMPLE_BYTES
                val smallFullBody = response.code == 200 && body.contentLength() in 1L..SAMPLE_BYTES.toLong()
                if (!hasPrefix && !smallFullBody) {
                    call.cancel()
                    return@use false
                }
                var remaining = SAMPLE_BYTES
                val buffer = ByteArray(8192)
                val input = body.byteStream()
                sample.outputStream().use { output ->
                    while (remaining > 0 && !probe.cancelled) {
                        val read = input.read(buffer, 0, minOf(buffer.size, remaining))
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        remaining -= read
                    }
                }
                // A misbehaving server must not be allowed to send the rest on close.
                if (remaining == 0) call.cancel()
                !probe.cancelled && remaining < SAMPLE_BYTES
            }
        } finally {
            probe.call = null
        }
    }
}
