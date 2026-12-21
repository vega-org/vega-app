// Standalone Android smoke test for the software playback path. Compile and
// dex with Vega's two FFmpeg Kotlin classes and Media3. Run via app_process
// with the native libraries on LD_LIBRARY_PATH and a video-only test.mp4
// in the supplied directory. Arguments: directory, speed, optional "lifecycle".
package com.vega;

import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.os.Looper;
import androidx.media3.common.Format;
import androidx.media3.decoder.DecoderInputBuffer;
import androidx.media3.decoder.VideoDecoderOutputBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import androidx.media3.exoplayer.DecoderCounters;
import androidx.media3.exoplayer.FormatHolder;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.exoplayer.RendererConfiguration;
import androidx.media3.common.C;
import androidx.media3.exoplayer.source.SampleStream;
import androidx.media3.exoplayer.analytics.PlayerId;
import androidx.media3.common.util.Clock;
import android.graphics.SurfaceTexture;
import android.view.Surface;

public class FfmpegPlaybackTest {
    private static long nowUs() {
        return android.os.SystemClock.elapsedRealtime() * 1000;
    }

    public static void main(String[] args) throws Exception {
        if (Looper.myLooper() == null) Looper.prepare();
        MediaExtractor media = new MediaExtractor();
        media.setDataSource(args[0] + "/test.mp4");
        media.selectTrack(0);
        MediaFormat track = media.getTrackFormat(0);
        List<byte[]> csd = new ArrayList<>();
        for (String key : new String[]{"csd-0", "csd-1"}) {
            java.nio.ByteBuffer bytes = track.getByteBuffer(key);
            if (bytes == null) continue;
            byte[] data = new byte[bytes.remaining()];
            bytes.get(data);
            csd.add(data);
        }
        Format format = new Format.Builder().setSampleMimeType(track.getString("mime"))
            .setWidth(track.getInteger("width")).setHeight(track.getInteger("height"))
            .setInitializationData(csd).build();
        FfmpegVideoRenderer renderer = new FfmpegVideoRenderer(args[0], 0, null, null, 1);
        SampleStream stream = new SampleStream() {
            boolean first = true;
            public boolean isReady() { return true; }
            public void maybeThrowError() {}
            public int skipData(long positionUs) { return 0; }
            public int readData(FormatHolder holder, DecoderInputBuffer input, int flags) {
                if (first || (flags & FLAG_REQUIRE_FORMAT) != 0) {
                    first = false;
                    holder.format = format;
                    return C.RESULT_FORMAT_READ;
                }
                if (media.getSampleTime() < 0) input.addFlag(C.BUFFER_FLAG_END_OF_STREAM);
                else {
                    input.timeUs = media.getSampleTime();
                    if ((media.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) input.addFlag(C.BUFFER_FLAG_KEY_FRAME);
                    if ((flags & FLAG_OMIT_SAMPLE_DATA) == 0) {
                        input.ensureSpaceForWrite((int)media.getSampleSize());
                        int size = media.readSampleData(input.data, 0);
                        input.data.position(size);
                    }
                    if ((flags & FLAG_PEEK) == 0) media.advance();
                }
                return C.RESULT_BUFFER_READ;
            }
        };
        SurfaceTexture texture = new SurfaceTexture(false);
        texture.setDefaultBufferSize(format.width, format.height);
        Surface surface = new Surface(texture);
        renderer.init(0, PlayerId.UNSET, Clock.DEFAULT);
        renderer.handleMessage(Renderer.MSG_SET_VIDEO_OUTPUT, surface);
        renderer.enable(RendererConfiguration.DEFAULT, new Format[]{format}, stream, 0, false, true, 0, 0, null);
        renderer.setCurrentStreamFinal();
        float speed = Float.parseFloat(args[1]);
        renderer.setPlaybackSpeed(speed, speed);
        for (int i = 0; i < 40; i++) {
            renderer.render(0, nowUs());
            Thread.sleep(10);
        }
        renderer.start();
        java.lang.reflect.Field field = androidx.media3.exoplayer.video.DecoderVideoRenderer.class.getDeclaredField("decoderCounters");
        field.setAccessible(true);
        DecoderCounters counters = (DecoderCounters)field.get(renderer);
        if (args.length > 2 && "lifecycle".equals(args[2])) {
            // Interrupt active playback, discard queued output, and replace
            // the surface before resuming from the first sync sample.
            long begin = System.nanoTime();
            while (counters.renderedOutputBufferCount < 5) {
                long elapsedUs = (System.nanoTime() - begin) / 1000;
                if (elapsedUs > 5_000_000 || renderer.isEnded()) throw new AssertionError("No frames");
                renderer.render((long) (elapsedUs * speed), nowUs());
                Thread.sleep(8);
            }
            renderer.stop();
            renderer.handleMessage(Renderer.MSG_SET_VIDEO_OUTPUT, null);
            surface.release();
            texture.release();
            media.seekTo(0, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            renderer.resetPosition(0);
            renderer.setCurrentStreamFinal();
            texture = new SurfaceTexture(false);
            texture.setDefaultBufferSize(format.width, format.height);
            surface = new Surface(texture);
            renderer.handleMessage(Renderer.MSG_SET_VIDEO_OUTPUT, surface);
            renderer.start();
        }
        int initialCount = counters.renderedOutputBufferCount;
        List<Long> renderTimes = new ArrayList<>();
        long start = System.nanoTime();
        long timeoutUs = (long) (track.getLong(MediaFormat.KEY_DURATION) / speed) + 5_000_000;
        while (!renderer.isEnded()) {
            long tick = System.nanoTime();
            long elapsedUs = (tick - start) / 1000;
            if (elapsedUs > timeoutUs) throw new AssertionError("Playback stalled");
            renderer.render((long) (elapsedUs * speed), nowUs());
            renderTimes.add((System.nanoTime() - tick) / 1000);
            Thread.sleep(8);
        }
        renderer.stop();
        if (counters.renderedOutputBufferCount <= initialCount) throw new AssertionError("No video output");
        Collections.sort(renderTimes);
        System.out.println(speed + "x duration " + (System.nanoTime() - start) / 1_000_000
            + "ms, render p95 " + renderTimes.get(renderTimes.size() * 95 / 100) + "us " + counters);

        renderer.disable();
        renderer.reset();
        renderer.release();
        media.release();
        surface.release();
        texture.release();
    }
}
