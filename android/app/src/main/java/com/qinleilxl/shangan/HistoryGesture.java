package com.qinleilxl.shangan;

import android.graphics.PointF;
import android.util.SparseArray;
import android.view.MotionEvent;

/** Recognize on Android's contact stream, before WebView can merge
 * consecutive taps or convert the first finger's movement into a scroll. */
final class HistoryGesture {
    private static final long TAP_MS = 450, GAP_MS = 500, HOLD_MS = 600;
    private final SparseArray<PointF> starts = new SparseArray<>(3);
    private final float slop;
    private final boolean oppoPad;
    private int previous;
    private long released, secondDown, firstUp;
    private long thirdDown, interrupted;
    private float interruptedX, interruptedY;

    HistoryGesture(float density, boolean oppoPad) {
        slop = 24 * density;
        this.oppoPad = oppoPad;
    }

    void reset() {
        starts.clear();
        previous = 0;
        interrupted = 0;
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
        if (rejected) {
            reset();
            return null;
        }
        // ViewGroup can forward CANCEL without translating window coordinates
        // to this view. Its coordinates are not movement samples. Use only
        // the validated child-local contacts from before the interruption.
        if (action == MotionEvent.ACTION_CANCEL) return interruptedTap(event, now);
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
            if (starts.size() == 3) thirdDown = now;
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

        interrupted = 0;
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

    // ColorOS on OPD2101 can take over as soon as finger three lands, even
    // with both screenshot gestures disabled. Never infer a missing finger.
    // Keep this pair separate from completed taps, palm rejection and holds.
    private String interruptedTap(MotionEvent event, long now) {
        if (!oppoPad || starts.size() != 3 || event.getPointerCount() != 3 || firstUp != 0 ||
                thirdDown - event.getDownTime() > 120 || now < thirdDown || now - thirdDown > 45) {
            reset();
            return null;
        }
        PointF a = starts.valueAt(0), b = starts.valueAt(1), c = starts.valueAt(2);
        float x = (a.x + b.x + c.x) / 3;
        float y = (a.y + b.y + c.y) / 3;
        long gap = thirdDown - interrupted;
        float dx = x - interruptedX, dy = y - interruptedY;
        boolean match = interrupted != 0 && gap >= 90 && gap <= 450 &&
                dx * dx + dy * dy <= 9 * slop * slop;
        reset();
        if (match) return "redo";
        interrupted = thirdDown;
        interruptedX = x;
        interruptedY = y;
        released = now;
        return null;
    }

    private boolean moved(PointF start, float x, float y) {
        float dx = start.x - x, dy = start.y - y;
        return dx * dx + dy * dy > slop * slop;
    }
}
