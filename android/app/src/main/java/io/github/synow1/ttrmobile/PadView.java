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

        /** While fitting: a finger showed where its button goes. */
        void fitted();
    }

    static final class Button {
        final String id;
        final String name;
        Keys key;
        float x, y; // middle, as a share of the screen
        float size; // dp
        float ratio = 1; // width to height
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

        Button ratio(float r) {
            ratio = r;
            return this;
        }

        /** Half the width in dp: the hard drop is a long key. */
        float half() {
            return size / 2 * ratio;
        }

        /** Sliding a thumb from one of these to another moves the press along with it. */
        boolean slides() {
            return id.equals("left") || id.equals("right") || id.equals("soft");
        }
    }

    // For two thumbs: the left one only moves, the right one turns and drops, so both can work at once, and the middle
    // of the screen stays free for the board.
    private static List<Button> thumbs(boolean wide, float k) {
        List<Button> l = new ArrayList<>();
        if (wide) {
            l.add(new Button("left", "왼쪽", Keys.LEFT, .077, .657, 96 * k, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .197, .657, 96 * k, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .137, .885, 76 * k, true));
            l.add(new Button("hold", "홀드", Keys.C, .137, .4, 72 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .813, .615, 92 * k, true));
            l.add(new Button("cw", "시계 회전", Keys.UP, .928, .615, 92 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .8705, .86, 92 * k, true).ratio(2.1f));
            l.add(new Button("flip", "180 회전", Keys.A, .8705, .385, 68 * k, true));
            l.add(new Button("cw2", "시계 회전 하나 더", Keys.X, .74, .385, 60 * k, false));
            l.add(new Button("esc", "나가기", Keys.ESC, .045, .1, 44 * k, true));
            l.add(new Button("retry", "다시", Keys.R, .955, .1, 44 * k, true));
        } else {
            l.add(new Button("esc", "나가기", Keys.ESC, .42, .645, 44 * k, true));
            l.add(new Button("retry", "다시", Keys.R, .58, .645, 44 * k, true));
            l.add(new Button("hold", "홀드", Keys.C, .26, .705, 64 * k, true));
            l.add(new Button("flip", "180 회전", Keys.A, .74, .705, 64 * k, true));
            l.add(new Button("left", "왼쪽", Keys.LEFT, .135, .803, 92 * k, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .37, .803, 92 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .63, .803, 92 * k, true));
            l.add(new Button("cw", "시계 회전", Keys.UP, .865, .803, 92 * k, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .2525, .912, 82 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .7475, .912, 86 * k, true).ratio(2.1f));
            l.add(new Button("cw2", "시계 회전 하나 더", Keys.X, .91, .705, 56 * k, false));
        }
        return l;
    }

    // Laid out like the keyboard TETR.IO is played on, with its default keys: Z X C and the space bar under the left
    // thumb, the arrow keys under the right one. k makes the keys fit small and large screens.
    private static List<Button> keyboard(boolean wide, float k) {
        List<Button> l = new ArrayList<>();
        if (wide) {
            l.add(new Button("flip", "180 회전", Keys.A, .055, .41, 54 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .055, .615, 66 * k, true));
            l.add(new Button("cw2", "시계 회전", Keys.X, .135, .615, 66 * k, true));
            l.add(new Button("hold", "홀드", Keys.C, .215, .615, 66 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .135, .82, 70 * k, true).ratio(2.6f));
            l.add(new Button("cw", "위 (시계 회전)", Keys.UP, .858, .615, 68 * k, true));
            l.add(new Button("left", "왼쪽", Keys.LEFT, .775, .81, 70 * k, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .858, .81, 70 * k, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .941, .81, 70 * k, true));
            l.add(new Button("esc", "나가기", Keys.ESC, .045, .1, 44 * k, true));
            l.add(new Button("retry", "다시", Keys.R, .955, .1, 44 * k, true));
        } else {
            l.add(new Button("esc", "나가기", Keys.ESC, .42, .645, 44 * k, true));
            l.add(new Button("retry", "다시", Keys.R, .58, .645, 44 * k, true));
            l.add(new Button("flip", "180 회전", Keys.A, .09, .705, 50 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .09, .785, 58 * k, true));
            l.add(new Button("cw2", "시계 회전", Keys.X, .242, .785, 58 * k, true));
            l.add(new Button("hold", "홀드", Keys.C, .394, .785, 58 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .242, .868, 66 * k, true).ratio(2.6f));
            l.add(new Button("cw", "위 (시계 회전)", Keys.UP, .758, .785, 60 * k, true));
            l.add(new Button("left", "왼쪽", Keys.LEFT, .606, .864, 60 * k, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .758, .864, 60 * k, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .91, .864, 60 * k, true));
        }
        return l;
    }

    private List<Button> defaults() {
        float w = getWidth() / dp, h = getHeight() / dp;
        float k = wide ? clamp(Math.min(w / 914, h / 411), .7f, 1.3f) : clamp(Math.min(w / 411, h / 890), .7f, 1.3f);
        return keyboard ? keyboard(wide, k) : thumbs(wide, k);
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
    private Button fitting; // waits for a finger to show its place
    private float grabX, grabY;
    boolean keyboard; // laid out like one, not for two thumbs
    float opacity;
    boolean haptics;

    PadView(Context c, SharedPreferences prefs, Listener listener) {
        super(c);
        this.prefs = prefs;
        this.listener = listener;
        keyboard = prefs.getBoolean("keyboard", true);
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
        return (keyboard ? "keys_" : "thumbs_") + (wide ? "wide" : "tall");
    }

    /** Each of the two layouts keeps the player's own changes. */
    void setKeyboard(boolean on) {
        releaseAll();
        keyboard = on;
        prefs.edit().putBoolean("keyboard", on).apply();
        load();
        pick(null);
    }

    private void load() {
        buttons = defaults();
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
            buttons = defaults();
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

    // ------------------------------------------------------------ fitting to the player's own fingers

    Button button(String id) {
        for (Button b : buttons) if (b.id.equals(id)) return b;
        throw new IllegalArgumentException(id);
    }

    /** The next finger to touch the screen places this button. */
    void fit(String id) {
        fitting = button(id);
        invalidate();
    }

    /** Starts with an empty screen; nothing is kept until fitted(true). */
    void startFit() {
        releaseAll();
        for (Button b : buttons) if (!ends(b)) b.on = false;
        invalidate();
    }

    void endFit(boolean keep) {
        fitting = null;
        if (keep) {
            size();
            save();
        } else load();
        invalidate();
    }

    private static boolean ends(Button b) {
        return b.id.equals("esc") || b.id.equals("retry");
    }

    /** As large as the places the fingers chose allow without one lying on another. */
    private void size() {
        float w = getWidth() / dp, h = getHeight() / dp;
        for (Button b : buttons) if (b.on && !ends(b)) b.size = 84;
        for (boolean again = true; again; ) {
            again = false;
            for (Button b : buttons) {
                if (!b.on || ends(b)) continue;
                b.x = clamp(b.x * w, b.half(), w - b.half()) / w;
                b.y = clamp(b.y * h, b.size / 2, h - b.size / 2) / h;
            }
            for (Button a : buttons)
                for (Button b : buttons) {
                    if (a == b || !a.on || !b.on || ends(a) || a.size <= 40) continue;
                    if (Math.abs(a.x - b.x) * w >= a.half() + b.half() + 2 || Math.abs(a.y - b.y) * h >= (a.size + b.size) / 2 + 2) continue;
                    a.size = Math.max(40, a.size - 1);
                    again = true;
                }
        }
    }

    // ------------------------------------------------------------ touch

    private static final float NEAR = 22; // dp

    private Button at(float x, float y, float reach) {
        Button best = null;
        float near = Float.MAX_VALUE;
        for (Button b : buttons) {
            if (!b.on && !editing) continue;
            float aside = Math.abs(x - b.x * getWidth()) - (b.half() - b.size / 2) * dp; // past the round end of a long key
            float d = (float) Math.hypot(Math.max(0, aside), y - b.y * getHeight());
            // Glass has no edges to feel, so a finger a little off still gets the nearest key; not the two that end a game
            d -= b.size * dp / 2;
            if (d < (editing || ends(b) || reach == 0 ? reach : NEAR) * dp && d < near) {
                near = d;
                best = b;
            }
        }
        return best;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        if (fitting != null) {
            if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN) {
                int i = e.getActionIndex();
                fitting.x = e.getX(i) / getWidth();
                fitting.y = e.getY(i) / getHeight();
                fitting.on = true;
                performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                listener.fitted();
            }
            return true;
        }
        if (editing) return arrange(e);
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
                // ↓ lies between ← and →: crossing it on the way is no soft drop
                if (now != null && now != was && now.slides() && !now.id.equals("soft")) hold(finger, now);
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
                    float r = picked.size * dp / 2, w = Math.min(picked.half() * dp, getWidth() / 2f);
                    picked.x = clamp(x + grabX, w, getWidth() - w) / getWidth();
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
        if (editing || fitting != null) c.drawColor(0x99060504);
        for (Button b : buttons) {
            if (!b.on && !editing) continue;
            boolean down = held.indexOfValue(b) >= 0;
            float cx = b.x * getWidth(), cy = b.y * getHeight(), r = b.size * dp / 2;
            float a = editing ? (b.on ? 1 : .35f) : opacity;
            box.set(cx - b.half() * dp, cy - r, cx + b.half() * dp, cy + r);
            float round = r * .62f;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(down ? tint(0xFFF57206, Math.min(1, a + .35f)) : tint(0xFF1C1712, a));
            c.drawRoundRect(box, round, round, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth((b == picked ? 3 : 1.5f) * dp);
            paint.setColor(b == picked ? 0xFFFF9A3C : tint(0xFFFFECD6, a * .45f));
            c.drawRoundRect(box, round, round, paint);
            paint.setColor(tint(0xFFFFFFFF, Math.min(1, a + .3f)));
            // The key's own name in small below the picture, as on a keyboard
            boolean named = keyboard && !b.slides() && !b.id.equals("esc") && !b.id.equals("retry");
            icon(c, b, cx, named ? cy - r * .16f : cy, r * (named ? .36f : b.ratio > 1 ? .5f : .42f));
            if (named) {
                paint.setStyle(Paint.Style.FILL);
                paint.setTextSize(r * .3f);
                paint.setColor(tint(0xFFFFFFFF, Math.min(1, a + .1f)));
                c.drawText(b.key.label, cx, cy + r * .74f, paint);
            }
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
            case "cw2":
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
