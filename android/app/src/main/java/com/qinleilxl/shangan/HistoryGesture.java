package com.qinleilxl.shangan;

import android.graphics.PointF;
import android.util.SparseArray;
import android.view.MotionEvent;

/** Recognize on Android's complete contact stream, before WebView can merge
 * consecutive taps or convert the first finger's movement into a scroll. */
final class HistoryGesture {
    private static final long TAP_MS = 450, GAP_MS = 500, HOLD_MS = 600;
    private final SparseArray<PointF> starts = new SparseArray<>(3);
    private final float slop;
    private int previous;
    private long released, secondDown, firstUp;

    HistoryGesture(float density) {
        slop = 24 * density;
    }

    void reset() {
        starts.clear();
        previous = 0;
    }

    boolean multi() {
        return starts.size() >= 2;
    }

    String accept(MotionEvent event, boolean inPaper, boolean rejected) {
        int action = event.getActionMasked();
        long now = event.getEventTime();
        if (action == MotionEvent.ACTION_DOWN) {
            if (starts.size() != 0 || now - released > GAP_MS) reset();
            firstUp = 0;
        } else if (starts.size() == 0) {
            return null;
        }
        if (rejected || action == MotionEvent.ACTION_CANCEL) {
            reset();
            return null;
        }
        if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN) {
            int index = event.getActionIndex();
            int tool = event.getToolType(index);
            if (!inPaper || firstUp != 0 || starts.size() >= 3 ||
                    (tool != MotionEvent.TOOL_TYPE_FINGER && tool != MotionEvent.TOOL_TYPE_UNKNOWN)) {
                reset();
                return null;
            }
            starts.put(event.getPointerId(index), new PointF(event.getX(index), event.getY(index)));
            if (starts.size() == 2) secondDown = now;
        }
        // Android compacts indices as fingers lift. Track the original IDs,
        // including batched movement, until the last finger has lifted.
        for (int i = 0; i < event.getPointerCount(); i++) {
            PointF start = starts.get(event.getPointerId(i));
            if (start == null || moved(start, event.getX(i), event.getY(i))) {
                reset();
                return null;
            }
            for (int h = 0; h < event.getHistorySize(); h++) {
                if (moved(start, event.getHistoricalX(i, h), event.getHistoricalY(i, h))) {
                    reset();
                    return null;
                }
            }
        }
        if (action == MotionEvent.ACTION_POINTER_UP && firstUp == 0) firstUp = now;
        if (action != MotionEvent.ACTION_UP) return null;

        int fingers = starts.size();
        starts.clear();
        // Alternative for systems that reserve three-finger gestures. Require
        // both fingers to stay down together, and never commit on cancellation.
        if (fingers == 2 && secondDown - event.getDownTime() <= 250 && firstUp - secondDown >= HOLD_MS) {
            previous = 0;
            return "redo";
        }
        if (fingers < 2 || now - event.getDownTime() > TAP_MS) {
            previous = 0;
        } else if (fingers == previous) {
            previous = 0;
            return fingers == 2 ? "undo" : "redo";
        } else {
            previous = fingers;
            released = now;
        }
        return null;
    }

    private boolean moved(PointF start, float x, float y) {
        float dx = start.x - x, dy = start.y - y;
        return dx * dx + dy * dy > slop * slop;
    }
}
