package com.qinleilxl.shangan;

import android.net.Uri;
import android.os.Build;
import android.view.HapticFeedbackConstants;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;

/** Single fingers go to WebView. A pen can take over from a resting hand or
 * a multi-finger gesture, but a finger can never take over from the tip. */
final class TabletView extends WebView {
    private WebMessagePort channel;
    private final HistoryGesture history;
    private boolean writing;
    private int pointer = -1;
    private boolean suppressTouch;
    private float top, bottom;
    private float pressureMax = 1;
    private boolean testing;
    private final MainActivity owner;
    private String sheet = "";

    TabletView(MainActivity parent) {
        super(parent);
        owner = parent;
        history = new HistoryGesture(getResources().getDisplayMetrics().density,
                "OPPO".equalsIgnoreCase(Build.MANUFACTURER) && "OPD2101".equals(Build.MODEL));
        if (Build.VERSION.SDK_INT >= 33) setAutoHandwritingEnabled(false);
    }

    // Pass a message port only to the packaged top-level page. No Java object or
    // native capabilities are exposed to login pages, redirects or subframes.
    void connect(Uri origin) {
        if (channel != null) return;
        WebMessagePort[] ports = createWebMessageChannel();
        channel = ports[0];
        channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (port != channel) return;
                String data = message.getData();
                if ("bars-dark".equals(data) || "bars-light".equals(data)) {
                    owner.setDarkBars("bars-dark".equals(data));
                    return;
                }
                if ("question-turn".equals(data)) {
                    performHapticFeedback(Build.VERSION.SDK_INT >= 30
                            ? HapticFeedbackConstants.GESTURE_END : HapticFeedbackConstants.CLOCK_TICK);
                    return;
                }
                testing = "test".equals(data);
                if ("background".equals(data)) {
                    owner.moveTaskToBack(true);
                    return;
                }
                String[] parts = data.split(" ");
                if ((parts.length == 3 || (parts.length == 4 && "browse".equals(parts[3]))) &&
                        parts[0].matches("[a-zA-Z0-9_-]+")) {
                    try {
                        float start = Float.parseFloat(parts[1]);
                        float end = Float.parseFloat(parts[2]);
                        if (start >= 0 && end > start && Float.isFinite(end)) {
                            if (!sheet.equals(parts[0])) history.reset();
                            writing = parts.length == 3;
                            top = start;
                            bottom = end;
                            sheet = parts[0];
                            return;
                        }
                    } catch (NumberFormatException ignored) { }
                }
                sheet = "";
                history.reset();
                pointer = -1;
            }
        });
        postWebMessage(new WebMessage("shangan-pad", new WebMessagePort[]{ports[1]}), origin);
        sendSystemTheme();
    }

    void sendSystemTheme() {
        send(owner.systemDark() ? "system-dark" : "system-light");
    }

    boolean send(String data) {
        if (channel == null) return false;
        channel.postMessage(new WebMessage(data));
        return true;
    }

    void disconnect() {
        history.reset();
        if (channel != null) channel.close();
        channel = null;
        testing = false;
        suppressTouch = false;
        pointer = -1;
        sheet = "";
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) history.reset();
    }

    private void cancelWebTouch(MotionEvent e) {
        // The second pointer has not been dispatched to WebView. Including
        // it in CANCEL can leave Chromium waiting for a contact it never saw.
        int index = e.getActionMasked() == MotionEvent.ACTION_POINTER_DOWN && e.getActionIndex() == 0 ? 1 : 0;
        MotionEvent.PointerProperties contact = new MotionEvent.PointerProperties();
        MotionEvent.PointerCoords coords = new MotionEvent.PointerCoords();
        e.getPointerProperties(index, contact);
        e.getPointerCoords(index, coords);
        MotionEvent cancel = MotionEvent.obtain(e.getDownTime(), e.getEventTime(), MotionEvent.ACTION_CANCEL,
                1, new MotionEvent.PointerProperties[]{contact}, new MotionEvent.PointerCoords[]{coords},
                e.getMetaState(), e.getButtonState(), e.getXPrecision(), e.getYPrecision(), e.getDeviceId(),
                e.getEdgeFlags(), e.getSource(), e.getFlags());
        super.onTouchEvent(cancel);
        cancel.recycle();
    }

    private void sample(StringBuilder out, float x, float y, float pressure, long time) {
        float force = Float.isFinite(pressure) && pressure > 0 ? Math.min(1, pressure / pressureMax) : 0.5f;
        out.append(' ').append(x).append(' ').append(y).append(' ').append(force).append(' ').append(time);
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        int index = e.getActionIndex();
        if (action == MotionEvent.ACTION_DOWN) {
            suppressTouch = false;
            pointer = -1;
        }
        boolean down = action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN;
        if (testing && down) {
            send("probe " + e.getToolType(index) + " " + e.getX(index) + " " + e.getY(index));
        }
        boolean inPaper = !sheet.isEmpty() && e.getY(index) >= top && e.getY(index) < bottom;
        if (down && pointer == -1 && writing && inPaper) {
            int tool = e.getToolType(index);
            if (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER) {
                history.reset();
                InputDevice device = e.getDevice();
                InputDevice.MotionRange range = device == null ? null
                        : device.getMotionRange(MotionEvent.AXIS_PRESSURE, e.getSource());
                pressureMax = range != null && range.getMax() > 0 ? range.getMax() : 1;
                if (action == MotionEvent.ACTION_POINTER_DOWN && !suppressTouch) cancelWebTouch(e);
                suppressTouch = true;
                pointer = e.getPointerId(index);
                requestUnbufferedDispatch(e);
            }
        }
        boolean up = action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP;
        boolean rejected = up && Build.VERSION.SDK_INT >= 33 &&
                (e.getFlags() & MotionEvent.FLAG_CANCELED) != 0;
        if (pointer < 0 && !sheet.isEmpty()) {
            String command = history.accept(e, inPaper, rejected);
            if (history.multi() && !suppressTouch) {
                // Cancel the first contact before it can select an option or
                // add a compatibility stroke that would empty the redo stack.
                cancelWebTouch(e);
                suppressTouch = true;
                send(sheet + " multi");
            }
            if (command != null) send(sheet + " " + command);
        }
        if (!suppressTouch) {
            // Some WebViews translate a rejected final finger into a normal pointerup.
            // Cancel it before it can select an option or commit a compatibility stroke.
            if (rejected && action == MotionEvent.ACTION_UP) {
                cancelWebTouch(e);
                return true;
            }
            return super.onTouchEvent(e);
        }
        if (pointer < 0) return true;
        int i = e.findPointerIndex(pointer);
        if (action == MotionEvent.ACTION_CANCEL || i < 0 || (rejected && i == index)) {
            send(sheet + " cancel");
            pointer = -1;
            return true;
        }
        if ((down || up) && index != i) return true;
        if (!down && !up && action != MotionEvent.ACTION_MOVE) return true;
        boolean rubber = e.getToolType(i) == MotionEvent.TOOL_TYPE_ERASER;
        boolean side = (e.getButtonState() & (MotionEvent.BUTTON_STYLUS_PRIMARY |
                MotionEvent.BUTTON_STYLUS_SECONDARY)) != 0;
        StringBuilder packet = new StringBuilder(sheet).append(down ? " down" : up ? " up" : " move")
                .append(rubber ? " rubber" : side ? " side" : " pen");
        for (int h = 0; h < e.getHistorySize(); h++) {
            sample(packet, e.getHistoricalX(i,h), e.getHistoricalY(i,h),
                    e.getHistoricalPressure(i,h), e.getHistoricalEventTime(h));
        }
        sample(packet, e.getX(i), e.getY(i), e.getPressure(i), e.getEventTime());
        send(packet.toString());
        if (up) pointer = -1;
        return true;
    }
}
