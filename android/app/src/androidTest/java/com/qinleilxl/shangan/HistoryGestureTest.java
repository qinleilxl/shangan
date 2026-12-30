package com.qinleilxl.shangan;

import android.content.Context;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import static android.view.MotionEvent.*;

/** Exercise the device-specific recognizer with deterministic event times. */
public final class HistoryGestureTest {
    private final HistoryGesture history;
    private FrameLayout window;
    private String delivered;

    private HistoryGestureTest(boolean oppo) {
        history = new HistoryGesture(2.25f, oppo); // OPD2101 at 360 dpi.
    }

    // Reproduce the insets applied by MainActivity. Android can forward CANCEL
    // in window coordinates, while DOWN and POINTER_DOWN are child-local.
    public static void checkWindowInsets(Context context) {
        HistoryGestureTest pad = new HistoryGestureTest(true);
        pad.window = new FrameLayout(context);
        pad.window.setPadding(0, 66, 0, 0);
        pad.window.addView(new View(context) {
            @Override public boolean onTouchEvent(MotionEvent event) {
                pad.delivered = pad.history.accept(event, true, false);
                return true;
            }
        });
        pad.window.measure(View.MeasureSpec.makeMeasureSpec(2560, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(1600, View.MeasureSpec.EXACTLY));
        pad.window.layout(0, 0, 2560, 1600);
        pad.interrupt(1000, 3, 5, 0, 0, null);
        pad.interrupt(1192, 3, 2, 13, 0, "redo");
        pad.interrupt(2000, 3, 2, 0, 0, null);
        pad.interrupt(2192, 3, 2, 0, 80, null);
        pad.interrupt(2384, 3, 2, 0, 0, null);
    }

    public static void checkInterruptedTaps() {
        HistoryGestureTest other = new HistoryGestureTest(false);
        other.tap(1000, null);
        other.tap(1200, null);
        HistoryGestureTest pad = new HistoryGestureTest(true);
        pad.tap(1000, null);
        pad.tap(1181, "redo");
        pad.tap(1383, null);
        pad.history.reset(); // Backgrounding or changing the question.
        pad.tap(1566, null);
        pad.tap(2500, null);
        pad.interrupt(2700, 3, 2, 420, 0, null); // Far from the first tap.
        pad.interrupt(2900, 3, 2, 420, 80, null); // Moved.
        pad.interrupt(3100, 3, 2, 420, 0, null);
        pad.interrupt(3300, 3, 180, 420, 0, null); // Late cancellation.
        pad.interrupt(3500, 3, 2, 420, 0, null);
        pad.interrupt(3700, 2, 2, 420, 0, null); // Missing third finger.
        pad.interrupt(3900, 2, 2, 420, 0, null);
        pad.interrupt(4100, 3, 2, 420, 0, null);
        pad.interrupt(4300, 3, 2, 420, 0, "redo");
    }

    private void tap(long down, String expected) {
        interrupt(down, 3, 2, 0, 0, expected);
    }

    private void interrupt(long down, int count, int delay, int offset, int drift, String expected) {
        for (int i = 1; i <= count; i++) {
            int action = i == 1 ? ACTION_DOWN : ACTION_POINTER_DOWN | (i-1) << ACTION_POINTER_INDEX_SHIFT;
            dispatch(down, down + 8 * (i-1), action, i, offset, null);
        }
        long cancelled = down + 8 * (count-1) + delay;
        if (drift != 0) dispatch(down, cancelled - 1, ACTION_MOVE, count, offset + drift, null);
        dispatch(down, cancelled, ACTION_CANCEL, count, offset + drift, expected);
    }

    private void dispatch(long down, long now, int action, int count, int offset, String expected) {
        PointerProperties[] props = new PointerProperties[count];
        PointerCoords[] coords = new PointerCoords[count];
        for (int i = 0; i < count; i++) {
            props[i] = new PointerProperties();
            props[i].id = i;
            props[i].toolType = TOOL_TYPE_FINGER;
            coords[i] = new PointerCoords();
            coords[i].x = 320 + 150 * i + offset;
            coords[i].y = 560;
        }
        MotionEvent event = MotionEvent.obtain(down, now, action, count, props, coords,
                0, 0, 1, 1, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        String result;
        if (window == null) result = history.accept(event, true, false);
        else {
            delivered = null;
            window.dispatchTouchEvent(event);
            result = delivered;
        }
        event.recycle();
        if (!java.util.Objects.equals(expected, result))
            throw new AssertionError("At " + now + " expected " + expected + ", got " + result);
    }
}
