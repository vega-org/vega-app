import com.brentvatne.exoplayer.PcmVolumeGain;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

/** Standalone DSP regression checks: compile with PcmVolumeGain.java and run this class. */
public final class PcmVolumeGainTest {
    private static short[] process(PcmVolumeGain limiter, float gain, short... samples) {
        return processMode(limiter, gain, 0, samples);
    }

    private static short[] processMode(PcmVolumeGain limiter, float gain, int mode, short... samples) {
        ByteBuffer input = ByteBuffer.allocateDirect(samples.length * 2).order(ByteOrder.LITTLE_ENDIAN);
        for (short sample : samples) input.putShort(sample);
        input.flip();
        ByteBuffer output = ByteBuffer.allocateDirect(input.remaining()).order(ByteOrder.LITTLE_ENDIAN);
        limiter.process(input, output, gain, mode);
        if (input.hasRemaining()) throw new AssertionError("Input was not consumed");
        output.flip();
        short[] actual = new short[samples.length];
        for (int i = 0; i < actual.length; i++) actual[i] = output.getShort();
        return actual;
    }

    private static void verify(float gain, short[] samples, short[] expected) {
        PcmVolumeGain limiter = new PcmVolumeGain();
        limiter.reset(48000, samples.length);
        short[] actual = process(limiter, gain, samples);
        if (!Arrays.equals(actual, expected)) throw new AssertionError(Arrays.toString(actual));
    }

    private static void verifyLimiter(int rate) {
        PcmVolumeGain limiter = new PcmVolumeGain();
        limiter.reset(rate, 2);
        short[] stereo = {6000, -24000};
        short[] peak = process(limiter, 4f, stereo);
        if (peak[0] != 8192 || peak[1] != -32767) throw new AssertionError("Stereo balance");
        short[] quiet = {1000, -1000};
        int held = process(limiter, 4f, quiet)[0];
        if (held != 1365) throw new AssertionError("Peak not held between buffers");
        process(limiter, 4f, new short[rate / 10]); // 50 ms of stereo silence
        int recovering = process(limiter, 4f, quiet)[0];
        if (recovering <= held || recovering >= 4000) throw new AssertionError("Abrupt release");
        process(limiter, 4f, new short[rate / 2]);
        if (process(limiter, 4f, quiet)[0] != 4000) throw new AssertionError("Gain not restored");
        process(limiter, 4f, stereo);
        if (!Arrays.equals(process(limiter, 1f, quiet), quiet)) throw new AssertionError("Unity");
        if (process(limiter, 4f, quiet)[0] != 4000) throw new AssertionError("Stale peak");

        // Check steady-state distortion on a loud 1 kHz tone at maximum boost.
        short[] tone = new short[rate];
        limiter.reset(rate, 1);
        for (int i = 0; i < rate; i++) {
            tone[i] = (short) Math.round(24000 * Math.sin(2 * Math.PI * 1000 * i / rate));
        }
        short[] limited = process(limiter, 4f, tone);
        double error = 0, signal = 0;
        for (int i = rate / 2; i < rate; i++) {
            double reference = tone[i] * 32767.0 / 24000;
            error += Math.pow(limited[i] - reference, 2);
            signal += reference * reference;
        }
        if (Math.sqrt(error / signal) > 0.001) throw new AssertionError("Tone distortion");
    }

    public static void main(String[] args) {
        PcmVolumeGain modes = new PcmVolumeGain();
        modes.reset(48000, 2);
        short[] speech = processMode(modes, 1f, 1, (short)4000, (short)4000, (short)4000, (short)-4000);
        if (!Arrays.equals(speech, new short[]{6000,6000,4000,-4000})) throw new AssertionError("Mid boost");
        modes.reset(48000, 2);
        short[] night = processMode(modes, 1f, 2, (short)1000, (short)1000, (short)30000, (short)-30000);
        if (night[0] != 2000 || night[2] >= 15000 || night[3] != -night[2]) throw new AssertionError("Night compression");

        short[] sixChannels = {1000, -1000, 2000, -2000, 3000, -3000};
        verify(2f, sixChannels, new short[]{2000, -2000, 4000, -4000, 6000, -6000});
        verify(1.5f, new short[]{1000, -1000}, new short[]{1500, -1500});
        verify(4f, sixChannels, new short[]{4000, -4000, 8000, -8000, 12000, -12000});
        verify(5f, new short[]{5000, -5000}, new short[]{20000, -20000});
        verify(4f, new short[]{20000, -20000, 32767, -32768}, new short[]{20000, -20000, 32767, -32768});
        verify(1f, sixChannels, sixChannels);
        verify(2f, new short[]{0, 0}, new short[]{0, 0});
        verifyLimiter(44100);
        verifyLimiter(48000);
        System.out.println("PCM gain, stereo limiting, recovery and tone checks passed");
    }
}
