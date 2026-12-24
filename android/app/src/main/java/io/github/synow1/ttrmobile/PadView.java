package io.github.synow1.ttrmobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.util.SparseArray;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** The buttons over the game. Touches that miss them go on to whatever is below. */
final class PadView extends View {
    interface Listener {
        void key(Keys key, boolean down);

        /** While arranging: the button now selected, or null. */
        void picked(Button b);
    }

    static final class Button {
        final String id;
        final String name;
        Keys key;
        float x, y; // middle, as a share of the screen
        float size; // dp
        boolean on;

        Button(String id, String name, Keys key, double x, double y, double size, boolean on) {
            this.id = id;
            this.name = name;
            this.key = key;
            this.x = (float) x;
            this.y = (float) y;
            this.size = (float) size;
            this.on = on;
        }

        /** Sliding a thumb from one of these to another moves the press along with it. */
        boolean slides() {
            return id.equals("left") || id.equals("right") || id.equals("soft");
        }
    }

    // TETR.IO's own default keys
    private static List<Button> defaults(boolean wide) {
        List<Button> l = new ArrayList<>();
        if (wide) {
            l.add(new Button("left", "왼쪽", Keys.LEFT, .065, .66, 72, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .175, .66, 72, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .12, .87, 72, true));
            l.add(new Button("hold", "홀드", Keys.C, .065, .42, 62, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .935, .84, 80, true));
            l.add(new Button("cw", "시계 회전", Keys.UP, .935, .58, 72, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .835, .72, 72, true));
            l.add(new Button("flip", "180 회전", Keys.A, .835, .47, 62, true));
            l.add(new Button("esc", "나가기", Keys.ESC, .045, .1, 44, true));
            l.add(new Button("retry", "다시", Keys.R, .955, .1, 44, true));
        } else {
            l.add(new Button("hold", "홀드", Keys.C, .13, .645, 62, true));
            l.add(new Button("esc", "나가기", Keys.ESC, .42, .645, 46, true));
            l.add(new Button("retry", "다시", Keys.R, .58, .645, 46, true));
            l.add(new Button("flip", "180 회전", Keys.A, .87, .645, 62, true));
            l.add(new Button("left", "왼쪽", Keys.LEFT, .13, .765, 80, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .355, .765, 80, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .645, .765, 80, true));
            l.add(new Button("cw", "시계 회전", Keys.UP, .87, .765, 80, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .2425, .885, 80, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .7575, .885, 86, true));
        }
        return l;
    }

    private final Listener listener;
    private final SharedPreferences prefs;
    private final float dp = getResources().getDisplayMetrics().density;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF box = new RectF();
    private final Path path = new Path();
    private final Matrix flip = new Matrix();
    private List<Button> buttons = new ArrayList<>();
    private boolean wide;
    private final SparseArray<Button> held = new SparseArray<>(); // by finger
    private final Map<Keys, Integer> presses = new EnumMap<>(Keys.class);
    private boolean editing;
    private Button picked;
    private float grabX, grabY;
    float opacity;
    boolean haptics;

    PadView(Context c, SharedPreferences prefs, Listener listener) {
        super(c);
        this.prefs = prefs;
        this.listener = listener;
        opacity = prefs.getFloat("opacity", .55f);
        haptics = prefs.getBoolean("haptics", true);
        paint.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
    }

    // ------------------------------------------------------------ layout

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        releaseAll();
        wide = w > h;
        load();
        pick(null);
    }

    private String slot() {
        return wide ? "pad_wide" : "pad_tall";
    }

    private void load() {
        buttons = defaults(wide);
        try {
            JSONArray a = new JSONArray(prefs.getString(slot(), "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                for (Button b : buttons)
                    if (b.id.equals(o.getString("id"))) {
                        b.key = Keys.valueOf(o.getString("key"));
                        b.x = (float) o.getDouble("x");
                        b.y = (float) o.getDouble("y");
                        b.size = (float) o.getDouble("size");
                        b.on = o.getBoolean("on");
                    }
            }
        } catch (JSONException | IllegalArgumentException e) {
            buttons = defaults(wide);
        }
        invalidate();
    }

    void save() {
        JSONArray a = new JSONArray();
        try {
            for (Button b : buttons)
                a.put(new JSONObject().put("id", b.id).put("key", b.key.name()).put("x", b.x).put("y", b.y).put("size", b.size).put("on", b.on));
        } catch (JSONException e) {
            return;
        }
        prefs.edit().putString(slot(), a.toString()).putFloat("opacity", opacity).putBoolean("haptics", haptics).apply();
        invalidate();
    }

    void reset() {
        prefs.edit().remove(slot()).apply();
        load();
        pick(null);
    }

    List<Button> buttons() {
        return buttons;
    }

    void setEditing(boolean on) {
        releaseAll();
        editing = on;
        pick(null);
    }

    void pick(Button b) {
        picked = b;
        invalidate();
        if (editing) listener.picked(b);
    }

    // ------------------------------------------------------------ touch

    private Button at(float x, float y, float reach) {
        Button best = null;
        float near = Float.MAX_VALUE;
        for (Button b : buttons) {
            if (!b.on && !editing) continue;
            float d = (float) Math.hypot(x - b.x * getWidth(), y - b.y * getHeight());
            if (d < b.size * dp / 2 + reach * dp && d < near) {
                near = d;
                best = b;
            }
        }
        return best;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (editing) return arrange(e);
        int action = e.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN) {
            int i = e.getActionIndex();
            Button b = at(e.getX(i), e.getY(i), 7);
            if (b == null) return action != MotionEvent.ACTION_DOWN; // a first touch beside the buttons is for the game
            hold(e.getPointerId(i), b);
        } else if (action == MotionEvent.ACTION_MOVE) {
            for (int i = 0; i < e.getPointerCount(); i++) {
                int finger = e.getPointerId(i);
                Button was = held.get(finger);
                if (was == null || !was.slides()) continue;
                Button now = at(e.getX(i), e.getY(i), 0);
                if (now != null && now != was && now.slides()) hold(finger, now);
            }
        } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP) {
            hold(e.getPointerId(e.getActionIndex()), null);
        } else if (action == MotionEvent.ACTION_CANCEL) {
            releaseAll();
        }
        return true;
    }

    private void hold(int finger, Button b) {
        Button was = held.get(finger);
        if (b == null) held.remove(finger);
        else held.put(finger, b);
        if (was != null) press(was.key, -1);
        if (b != null) {
            press(b.key, 1);
            if (haptics) performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
        }
        invalidate();
    }

    /** Two fingers may be on the same key: it goes up with the last one. */
    private void press(Keys k, int by) {
        Integer had = presses.get(k);
        int before = had == null ? 0 : had;
        int now = Math.max(0, before + by);
        presses.put(k, now);
        if (before == 0 && now == 1) listener.key(k, true);
        if (before == 1 && now == 0) listener.key(k, false);
    }

    void releaseAll() {
        held.clear();
        for (Map.Entry<Keys, Integer> p : presses.entrySet())
            if (p.getValue() > 0) {
                p.setValue(0);
                listener.key(p.getKey(), false);
            }
        invalidate();
    }

    private boolean arrange(MotionEvent e) {
        float x = e.getX(), y = e.getY();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                pick(at(x, y, 10));
                if (picked != null) {
                    grabX = picked.x * getWidth() - x;
                    grabY = picked.y * getHeight() - y;
                }
                break;
            case MotionEvent.ACTION_MOVE:
                if (picked != null) {
                    float r = picked.size * dp / 2;
                    picked.x = clamp(x + grabX, r, getWidth() - r) / getWidth();
                    picked.y = clamp(y + grabY, r, getHeight() - r) / getHeight();
                    invalidate();
                }
                break;
            default:
        }
        return true;
    }

    private static float clamp(float v, float lo, float hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    // ------------------------------------------------------------ drawing

    @Override
    protected void onDraw(Canvas c) {
        if (editing) c.drawColor(0x99060504);
        for (Button b : buttons) {
            if (!b.on && !editing) continue;
            boolean down = held.indexOfValue(b) >= 0;
            float cx = b.x * getWidth(), cy = b.y * getHeight(), r = b.size * dp / 2;
            float a = editing ? (b.on ? 1 : .35f) : opacity;
            box.set(cx - r, cy - r, cx + r, cy + r);
            float round = r * .62f;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(down ? tint(0xFFF57206, Math.min(1, a + .35f)) : tint(0xFF1C1712, a));
            c.drawRoundRect(box, round, round, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth((b == picked ? 3 : 1.5f) * dp);
            paint.setColor(b == picked ? 0xFFFF9A3C : tint(0xFFFFECD6, a * .45f));
            c.drawRoundRect(box, round, round, paint);
            paint.setColor(tint(0xFFFFFFFF, Math.min(1, a + .3f)));
            icon(c, b, cx, cy, r * .42f);
        }
    }

    private static int tint(int color, float alpha) {
        return (color & 0xFFFFFF) | (Math.round(alpha * 255) << 24);
    }

    private void icon(Canvas c, Button b, float x, float y, float s) {
        paint.setStrokeWidth(s * .3f);
        path.rewind();
        switch (b.id) {
            case "left":
                arrow(x, y, s, 180);
                break;
            case "right":
                arrow(x, y, s, 0);
                break;
            case "soft":
                arrow(x, y, s, 90);
                break;
            case "hard": // an arrow that lands
                path.moveTo(x, y - s);
                path.lineTo(x, y + s * .45f);
                path.moveTo(x - s * .7f, y - s * .2f);
                path.lineTo(x, y + s * .5f);
                path.lineTo(x + s * .7f, y - s * .2f);
                path.moveTo(x - s, y + s);
                path.lineTo(x + s, y + s);
                break;
            case "cw":
            case "ccw": { // most of a circle, with the arrow at its end on top
                float ex = x - s * .17f, ey = y - s * .98f;
                box.set(x - s, y - s, x + s, y + s);
                path.addArc(box, -25, 285);
                path.moveTo(ex - s * .3f, ey - s * .55f);
                path.lineTo(ex + s * .28f, ey - s * .02f);
                path.lineTo(ex - s * .22f, ey + s * .55f);
                if (b.id.equals("ccw")) {
                    flip.setScale(-1, 1, x, y);
                    path.transform(flip);
                }
                break;
            }
            default:
                paint.setStyle(Paint.Style.FILL);
                String t = b.id.equals("hold") ? "HOLD" : b.id.equals("flip") ? "180" : b.id.equals("esc") ? "ESC" : "R";
                paint.setTextSize(s * (t.length() > 3 ? .82f : t.length() > 1 ? .98f : 1.3f));
                c.drawText(t, x, y - (paint.ascent() + paint.descent()) / 2, paint);
                return;
        }
        paint.setStyle(Paint.Style.STROKE);
        c.drawPath(path, paint);
    }

    private void arrow(float x, float y, float s, int turn) {
        path.moveTo(x - s * .4f, y - s * .85f);
        path.lineTo(x + s * .5f, y);
        path.lineTo(x - s * .4f, y + s * .85f);
        flip.setRotate(turn, x, y);
        path.transform(flip);
    }
}
