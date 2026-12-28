import com.brentvatne.exoplayer.DelayRenderersFactory;
import com.brentvatne.exoplayer.VolumeBoostAudioProcessor;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Run against Media3's real BaseAudioProcessor with a minimal Delays holder. */
public final class VolumeBoostAudioProcessorTest {
    public static void main(String[] args) throws Exception {
        DelayRenderersFactory.Delays state = new DelayRenderersFactory.Delays();
        VolumeBoostAudioProcessor processor = new VolumeBoostAudioProcessor(state);
        processor.flush();
        processor.reset();
        processor.configure(new AudioProcessor.AudioFormat(48000, 2, C.ENCODING_PCM_16BIT));
        processor.flush();
        for (int round = 0; round < 3; round++) {
            ByteBuffer input = ByteBuffer.allocateDirect(4).order(ByteOrder.LITTLE_ENDIAN);
            input.putShort((short) 1000).putShort((short) -1000).flip();
            processor.queueInput(input);
            ByteBuffer output = processor.getOutput().order(ByteOrder.LITTLE_ENDIAN);
            if (output.remaining() != 4 || output.getShort() != 1000
                    || output.getShort() != -1000) throw new AssertionError("PCM corrupted");
            processor.queueInput(output); // Reproduce pipeline returning drained output.
            if (output.hasRemaining() || processor.getOutput().hasRemaining()) {
                throw new AssertionError("Empty input replayed stale PCM");
            }
            processor.queueInput(ByteBuffer.allocateDirect(0));
            if (processor.getOutput().hasRemaining()) throw new AssertionError("Empty output");
        }
        state.volumeGain = 4f;
        ByteBuffer frame = ByteBuffer.allocateDirect(4).order(ByteOrder.LITTLE_ENDIAN);
        frame.putShort((short) 24000).putShort((short) -6000).flip();
        processor.queueInput(frame);
        if (processor.getOutput().getShort() != 32767) throw new AssertionError("Peak");
        processor.flush(); // A seek must discard the old peak.
        frame.clear();
        frame.putShort((short) 5000).putShort((short) -5000).flip();
        processor.queueInput(frame);
        ByteBuffer boosted = processor.getOutput().order(ByteOrder.LITTLE_ENDIAN);
        if (boosted.getShort() != 20000 || boosted.getShort() != -20000) throw new AssertionError("Boost");
        System.out.println("Processor lifecycle, buffer reuse and seek reset passed");
    }
}
