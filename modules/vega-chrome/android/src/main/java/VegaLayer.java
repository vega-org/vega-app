package eightbitlab.com.blurview;

import android.graphics.Canvas;
import android.view.View;
import android.view.ViewGroup;
import androidx.annotation.RequiresApi;

// BlurTarget owns its display list. Replay it without copying pixels or
// redrawing the view hierarchy, which also contains native video surfaces.
@RequiresApi(31)
public final class VegaLayer {
    private VegaLayer() {}

    public static void draw(Canvas canvas, ViewGroup wrapper, float x, float y) {
        View child = wrapper.getChildAt(0);
        if (child == null || !(child.getParent() instanceof BlurTarget)
                || !canvas.isHardwareAccelerated()) return;
        BlurTarget target = (BlurTarget) child.getParent();
        if (target.renderNode == null) return;
        int[] pos = new int[2];
        target.getLocationInWindow(pos);
        int checkpoint = canvas.save();
        try {
            canvas.translate(pos[0] - x, pos[1] - y);
            canvas.drawRenderNode(target.renderNode);
        } finally {
            canvas.restoreToCount(checkpoint);
        }
    }
}
