package io.github.synow1.ttrmobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.util.Base64;
import android.util.SparseArray;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** The buttons over the game. Touches that miss them go on to whatever is below. */
final class PadView extends View {
    interface Listener {
        void key(Keys key, boolean down);

        /** A short touch that may have been meant for TETR.IO's own button under it; in px of this view, times as in MotionEvent. */
        void tap(float x, float y, long down, long up);

        /** While arranging: the button now selected, or null. */
        void picked(Button b);

        /** While fitting: a finger showed where its button goes. */
        void fitted();

        /** While both hands are being placed: how many fingers are down, or -1 once the buttons lie under them. */
        void hands(int fingers);
    }

    static final class Button {
        final String id;
        final String name;
        Keys key;
        float x, y; // middle, as a share of the screen
        long left; // when the last finger went off it
        float leanX, leanY; // dp from its middle to where the finger has been landing; never drawn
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
    // of the screen stays free for the board. Wide, nothing lies in the bottom corners: there a thumb has to curl.
    private static List<Button> thumbs(boolean wide, float k) {
        List<Button> l = new ArrayList<>();
        if (wide) {
            l.add(new Button("left", "왼쪽", Keys.LEFT, .095, .6, 96 * k, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .215, .6, 96 * k, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .155, .835, 76 * k, true));
            l.add(new Button("hold", "홀드", Keys.C, .155, .345, 72 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .795, .56, 92 * k, true));
            l.add(new Button("cw", "시계 회전", Keys.UP, .91, .56, 92 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .8525, .8, 92 * k, true).ratio(2.1f));
            l.add(new Button("flip", "180 회전", Keys.A, .8525, .33, 68 * k, true));
            l.add(new Button("cw2", "시계 회전 하나 더", Keys.X, .715, .33, 60 * k, false));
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

    // For a phone that lies flat, a finger for each key, with TETR.IO's default keys. Wide, they stand where the fingers of
    // someone who plays 40 LINES in 33 seconds this way come down, the space bar in the middle for a forefinger; X turns the
    // same way as the arrow, so it is hidden. k makes the keys fit small and large screens.
    private static List<Button> keyboard(boolean wide, float k) {
        List<Button> l = new ArrayList<>();
        if (wide) {
            l.add(new Button("flip", "180 회전", Keys.A, .134, .185, 90 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .188, .449, 90 * k, true));
            l.add(new Button("cw2", "시계 회전 하나 더", Keys.X, .115, .856, 84 * k, false));
            l.add(new Button("hold", "홀드", Keys.C, .286, .67, 90 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .484, .855, 96 * k, true).ratio(2.6f));
            l.add(new Button("cw", "시계 회전", Keys.UP, .779, .519, 76 * k, true));
            l.add(new Button("left", "왼쪽", Keys.LEFT, .729, .765, 90 * k, true));
            l.add(new Button("soft", "소프트드롭", Keys.DOWN, .847, .72, 88 * k, true));
            l.add(new Button("right", "오른쪽", Keys.RIGHT, .912, .457, 88 * k, true));
            l.add(new Button("esc", "나가기", Keys.ESC, .045, .1, 44 * k, true));
            l.add(new Button("retry", "다시", Keys.R, .955, .1, 44 * k, true));
        } else {
            l.add(new Button("esc", "나가기", Keys.ESC, .42, .645, 44 * k, true));
            l.add(new Button("retry", "다시", Keys.R, .58, .645, 44 * k, true));
            l.add(new Button("flip", "180 회전", Keys.A, .09, .705, 50 * k, true));
            l.add(new Button("ccw", "반시계 회전", Keys.Z, .09, .785, 58 * k, true));
            l.add(new Button("cw2", "시계 회전 하나 더", Keys.X, .242, .785, 58 * k, true));
            l.add(new Button("hold", "홀드", Keys.C, .394, .785, 58 * k, true));
            l.add(new Button("hard", "하드드롭", Keys.SPACE, .242, .868, 66 * k, true).ratio(2.6f));
            l.add(new Button("cw", "시계 회전", Keys.UP, .758, .785, 60 * k, true));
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
    boolean peek; // the buttons show only when pressed
    private long shown; // until when all of them show even so
    private String before; // the arrangement as it was when editing began
    private final SparseArray<float[]> hands = new SparseArray<>(); // finger to place, while placing both hands
    private boolean placing;
    private final Runnable settle = this::settled;
    Touches touches; // where the fingers land is written down there

    PadView(Context c, SharedPreferences prefs, Listener listener) {
        super(c);
        this.prefs = prefs;
        this.listener = listener;
        keyboard = prefs.getBoolean("keyboard", prefs.getBoolean("told", false)); // until 2.0.1 it was the one to begin with
        opacity = prefs.getFloat("opacity", .55f);
        haptics = prefs.getBoolean("haptics", true);
        peek = prefs.getBoolean("peek", false);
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
        edges();
        reveal();
    }

    void save() {
        JSONArray a = new JSONArray();
        try {
            for (Button b : buttons)
                a.put(new JSONObject().put("id", b.id).put("key", b.key.name()).put("x", b.x).put("y", b.y).put("size", b.size).put("on", b.on));
        } catch (JSONException e) {
            return;
        }
        prefs.edit().putString(slot(), a.toString()).putFloat("opacity", opacity).putBoolean("haptics", haptics).putBoolean("peek", peek).apply();
        edges();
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
        if (on) {
            save();
            before = current();
        } else if (before != null) {
            if (!before.equals(current())) prefs.edit().putString("previous", before).apply();
            before = null;
        }
        editing = on;
        straighten();
        edges();
        pick(null);
        reveal();
    }

    /** Swiping back does not start on the buttons at the sides, where a finger that slides would end up in the menu. */
    private void edges() {
        if (touches != null) touches.moved();
        List<Rect> l = new ArrayList<>();
        if (getVisibility() == VISIBLE && !editing)
            for (Button b : buttons) {
                if (!b.on || ends(b)) continue;
                float x = b.x * getWidth(), y = b.y * getHeight(), w = b.half() * dp, h = (b.size / 2 + NEAR) * dp;
                if (x - w < 32 * dp) l.add(new Rect(0, Math.round(y - h), Math.round(x + w), Math.round(y + h)));
                if (x + w > getWidth() - 32 * dp) l.add(new Rect(Math.round(x - w), Math.round(y - h), getWidth(), Math.round(y + h)));
            }
        setSystemGestureExclusionRects(l);
    }

    @Override
    protected void onVisibilityChanged(View changed, int visibility) {
        super.onVisibilityChanged(changed, visibility);
        edges();
    }

    // ------------------------------------------------------------ all of them larger or smaller

    /** The size of a button in the middle of them, in dp. */
    int size() {
        float sum = 0;
        int n = 0;
        for (Button b : buttons)
            if (b.on && !ends(b)) {
                sum += b.size;
                n++;
            }
        return n == 0 ? 0 : Math.round(sum / n);
    }

    /** One step larger or smaller, all in the same proportion; not past what a single one may be. */
    void scale(int d) {
        float by = d > 0 ? 1.06f : 1 / 1.06f;
        for (Button b : buttons) if (b.on && !ends(b) && (b.size * by < LEAST_SIZE || b.size * by > MOST_SIZE)) return;
        for (Button b : buttons)
            if (!ends(b)) {
                b.size = clamp(b.size * by, LEAST_SIZE, MOST_SIZE);
                inside(b);
            }
        save();
    }

    void resize(Button b, int d) {
        b.size = clamp(b.size + d * 6, LEAST_SIZE, MOST_SIZE);
        inside(b);
        save();
    }

    private static final int LEAST_SIZE = 36, MOST_SIZE = 130;

    /** Keeps the whole button on the screen. */
    private void inside(Button b) {
        float w = Math.min(b.half() * dp, getWidth() / 2f), h = b.size * dp / 2;
        b.x = clamp(b.x * getWidth(), w, getWidth() - w) / getWidth();
        b.y = clamp(b.y * getHeight(), h, getHeight() - h) / getHeight();
    }

    // ------------------------------------------------------------ kept arrangements

    /** This layout both ways up, as one piece of text; a way up never changed is left out and stands for the default. */
    private String current() {
        JSONObject o = new JSONObject();
        try {
            o.put("keyboard", keyboard);
            for (String way : new String[]{"wide", "tall"}) {
                String a = prefs.getString((keyboard ? "keys_" : "thumbs_") + way, null);
                if (a != null) o.put(way, new JSONArray(a));
            }
        } catch (JSONException e) {
            // what was there is unreadable and counts as never changed
        }
        return o.toString();
    }

    private void use(String kept) throws JSONException {
        JSONObject o = new JSONObject(kept);
        releaseAll();
        keyboard = o.getBoolean("keyboard");
        SharedPreferences.Editor e = prefs.edit().putBoolean("keyboard", keyboard);
        for (String way : new String[]{"wide", "tall"}) {
            String slot = (keyboard ? "keys_" : "thumbs_") + way;
            if (o.has(way)) e.putString(slot, o.getJSONArray(way).toString());
            else e.remove(slot);
        }
        e.apply();
        load();
        pick(null);
    }

    private JSONArray all() {
        try {
            return new JSONArray(prefs.getString("setups", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private void all(List<JSONObject> l) {
        prefs.edit().putString("setups", new JSONArray(l).toString()).apply();
    }

    private List<JSONObject> list() {
        List<JSONObject> l = new ArrayList<>();
        JSONArray a = all();
        for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i) != null) l.add(a.optJSONObject(i));
        return l;
    }

    List<String> setups() {
        List<String> names = new ArrayList<>();
        for (JSONObject o : list()) names.add(o.optString("name"));
        return names;
    }

    /** Whether the buttons lie now as in this one. */
    boolean isNow(int i) {
        return list().get(i).optString("pad").equals(current());
    }

    /** The name of the one in use; how many are kept if it is none of them, null without any. */
    String inUse() {
        List<String> names = setups();
        for (int i = 0; i < names.size(); i++) if (isNow(i)) return names.get(i);
        return names.isEmpty() ? null : "저장 " + names.size() + "개";
    }

    private static String freeName(String name, List<String> had) {
        name = name.trim();
        if (name.length() > 20) name = name.substring(0, 20);
        if (name.isEmpty()) name = "배치";
        String free = name;
        for (int i = 2; had.contains(free); i++) free = name + " (" + i + ")";
        return free;
    }

    /** Keeps what save() wrote down last. Never replaces one that is there. */
    void keep(String name) {
        add(name, current());
    }

    private void add(String name, String pad) {
        List<JSONObject> l = list();
        try {
            l.add(new JSONObject().put("name", freeName(name, setups())).put("pad", pad));
        } catch (JSONException e) {
            return;
        }
        all(l);
    }

    void rename(int i, String name) {
        List<JSONObject> l = list();
        List<String> others = setups();
        others.remove(i);
        try {
            l.get(i).put("name", freeName(name, others));
        } catch (JSONException e) {
            return;
        }
        all(l);
    }

    void replace(int i) {
        save();
        List<JSONObject> l = list();
        try {
            l.get(i).put("pad", current());
        } catch (JSONException e) {
            return;
        }
        all(l);
    }

    void forget(int i) {
        List<JSONObject> l = list();
        l.remove(i);
        all(l);
    }

    void use(int i) {
        String now = current(), pad = list().get(i).optString("pad");
        if (pad.equals(now)) return;
        boolean only = onlyPrevious();
        try {
            use(pad);
            if (!only) prefs.edit().putString("previous", now).apply();
        } catch (JSONException e) {
            load();
        }
    }

    boolean hasPrevious() {
        return prefs.contains("previous");
    }

    /** Whether that one has no name while the one in use has: a switch to another with a name does not push it out. */
    boolean onlyPrevious() {
        List<String> named = new ArrayList<>();
        for (JSONObject o : list()) named.add(o.optString("pad"));
        String before = prefs.getString("previous", null);
        return before != null && !named.contains(before) && named.contains(current());
    }

    /** Back to before the last change, or to the last one without a name (see above); once more undoes that. */
    void previous() {
        String now = current();
        try {
            use(prefs.getString("previous", ""));
            prefs.edit().putString("previous", now).apply();
        } catch (JSONException e) {
            load();
        }
    }

    private static final String CODE = "TTRKEYS:";

    /** For keeping one outside the app, whose own data goes when it is removed. */
    String code(int i) {
        return CODE + Base64.encodeToString(list().get(i).toString().getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
    }

    /** Adds the arrangement in such a code; false if there is none in it. */
    boolean paste(String text) {
        try {
            int at = text.indexOf(CODE);
            if (at < 0) return false;
            String code = text.substring(at + CODE.length()).trim().split("\\s")[0];
            JSONObject o = new JSONObject(new String(Base64.decode(code, Base64.DEFAULT), StandardCharsets.UTF_8));
            JSONObject pad = new JSONObject(o.getString("pad")), clean = new JSONObject().put("keyboard", pad.getBoolean("keyboard"));
            for (String way : new String[]{"wide", "tall"}) {
                if (!pad.has(way)) continue;
                JSONArray a = pad.getJSONArray(way), out = new JSONArray();
                for (int i = 0; i < a.length() && i < 20; i++) {
                    JSONObject b = a.getJSONObject(i);
                    out.put(new JSONObject().put("id", b.getString("id")).put("key", Keys.valueOf(b.getString("key")).name())
                        .put("x", clamp((float) b.getDouble("x"), 0, 1)).put("y", clamp((float) b.getDouble("y"), 0, 1))
                        .put("size", clamp((float) b.getDouble("size"), LEAST_SIZE, MOST_SIZE)).put("on", b.getBoolean("on")));
                }
                clean.put(way, out);
            }
            add(o.getString("name"), clean.toString());
            return true;
        } catch (JSONException | IllegalArgumentException e) {
            return false;
        }
    }

    // ------------------------------------------------------------ seen or not

    private static final int FADE = 450;

    /** Shows all the buttons for a moment, also where they show only when pressed. */
    void reveal() {
        shown = SystemClock.uptimeMillis() + 2000;
        invalidate();
    }

    /** How much of a button shows now, from 0 to 1. The two in the corners always do: no finger lies on them. */
    float seen(Button b) {
        if (!peek || editing || placing || fitting != null || ends(b) || !silent(b) && held.indexOfValue(b) >= 0) return 1;
        long gone = SystemClock.uptimeMillis() - (silent(b) ? shown : Math.max(shown, b.left));
        return clamp(1 - gone / (float) FADE, 0, 1);
    }

    /** Laid out like a keyboard, Space lies over the bottom of TETR.IO's board, is hit with every piece and never missed: pressing it shows nothing. For two thumbs it is a button like the others. */
    private boolean silent(Button b) {
        return keyboard && b.id.equals("hard") && !editing;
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

    /** All fingers at once: they are told apart by where they lie. */
    void placeHands() {
        startFit();
        fitting = null;
        hands.clear();
        placing = true;
    }

    private static final int LEAST = 6, MOST = 9;

    private void placeHands(MotionEvent e) {
        int action = e.getActionMasked();
        int gone = action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP ? e.getActionIndex() : -1;
        boolean moved = action != MotionEvent.ACTION_MOVE;
        if (moved) hands.clear();
        for (int i = 0; i < e.getPointerCount(); i++) {
            if (i == gone || action == MotionEvent.ACTION_CANCEL) continue;
            float[] was = hands.get(e.getPointerId(i));
            if (was != null && Math.hypot(was[0] - e.getX(i), was[1] - e.getY(i)) < 8 * dp) continue;
            hands.put(e.getPointerId(i), new float[]{e.getX(i), e.getY(i)});
            moved = true;
        }
        if (!moved) return;
        removeCallbacks(settle);
        if (hands.size() >= LEAST && hands.size() <= MOST) postDelayed(settle, 600); // once they lie still
        listener.hands(hands.size());
        invalidate();
    }

    private void settled() {
        if (!placing) return;
        List<float[]> f = new ArrayList<>();
        for (int i = 0; i < hands.size(); i++) f.add(hands.valueAt(i));
        f.sort((a, b) -> Float.compare(a[0], b[0]));
        int n = f.size();
        put("left", f.get(n - 3));
        put("soft", f.get(n - 2));
        put("right", f.get(n - 1));
        put("cw", new float[]{f.get(n - 2)[0], f.get(n - 2)[1] - 84 * dp}); // ↑ above ↓, for the same finger
        List<float[]> l = new ArrayList<>(f.subList(0, n - 3));
        // Thumbs lie lowest, on the inner side of the hand; the little finger can be as low, on the outer side
        float[] thumb = null;
        for (int t = n == MOST ? 2 : 1; t > 0; t--) {
            int at = l.size() - 1;
            for (int i = l.size() - 2; i >= Math.max(0, l.size() - 1 - t); i--) if (l.get(i)[1] > l.get(at)[1]) at = i;
            float[] p = l.remove(at);
            thumb = thumb == null ? p : new float[]{(thumb[0] + p[0]) / 2, (thumb[1] + p[1]) / 2};
        }
        put("hard", thumb);
        int k = l.size();
        put("hold", l.get(k - 1));
        // 180, Z and hold; of four fingers the middle one only rests. X turns like ↑ and is left out.
        float[] z = l.get(k == 2 ? 0 : 1);
        put("ccw", z);
        put("flip", k > 2 ? l.get(0) : new float[]{z[0], z[1] - 80 * dp}); // no finger of its own: above Z
        placing = false;
        hands.clear();
        endFit(true);
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        listener.hands(-1);
    }

    private void put(String id, float[] at) {
        Button b = button(id);
        b.x = at[0] / getWidth();
        b.y = at[1] / getHeight();
        b.on = true;
    }

    /** Starts with an empty screen; nothing is kept until fitted(true). */
    void startFit() {
        releaseAll();
        for (Button b : buttons) if (!ends(b)) b.on = false;
        invalidate();
    }

    void endFit(boolean keep) {
        fitting = null;
        placing = false;
        hands.clear();
        removeCallbacks(settle);
        if (keep) {
            String was = current();
            fill();
            save();
            prefs.edit().putString("previous", was).apply();
        } else load();
        straighten();
        reveal();
    }

    private static boolean ends(Button b) {
        return b.id.equals("esc") || b.id.equals("retry");
    }

    /** As large as the places the fingers chose allow without one lying on another. */
    private void fill() {
        float w = getWidth() / dp, h = getHeight() / dp;
        for (Button b : buttons) if (b.on && !ends(b)) b.size = 84;
        for (boolean again = true; again; ) {
            again = false;
            for (Button b : buttons) if (b.on && !ends(b)) inside(b);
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

    // dp around a button that are still its own: with the nearest one winning, each key is a zone and not a spot to hit
    private static final float NEAR = 44;
    // While pieces fall the hand is surely playing, and a finger that strayed further still means its key
    private static final float FAR = 56;
    // ↓ is pressed an eighth as often as ↑, so what lands between the two is mostly ↑ pulled short.
    // In 52 recorded rounds this many dp turned 10 of 13 such slips into ↑ and cost 1 of 283 wanted ↓
    private static final float YIELD = 9;
    // Without a press for this long nobody is playing: the zones shrink to the buttons, so that TETR.IO's own START and
    // options between them can be tapped
    private static final int IDLE = 4000;
    long pressed = -IDLE, retried; // retried: when R was last pressed, 0 if never
    // Pieces are falling as long as the last presses came this fast: 98% of 5,980 recorded touches. Otherwise a
    // touch on a button nobody sees there counts twice, as the key and as a tap on what TETR.IO shows, for its START lies
    // under Space and the zones of the keys around it; during play a tap on the board does nothing
    private static final int FALLING = 2500;
    private final long[] lately = new long[5];
    private int latest;
    private final SparseArray<float[]> taps = new SparseArray<>(); // finger: where it came down

    private boolean falling() {
        return lately[latest] > SystemClock.uptimeMillis() - FALLING; // the oldest of them
    }

    /** Whether this touch lies on something the player sees as a button. */
    private boolean plain(Button b, float x, float y) {
        return !silent(b) && seen(b) > 0 && at(x, y, 0, false) == b;
    }

    private Button at(float x, float y, float reach) {
        if (reach == 0 || editing) return at(x, y, reach, false);
        // What is drawn counts as drawn. With a finger for each key the hand strays without a look at it, until one finger
        // lands on the rim of another's key: there only the inner part is sure, and the rim is part of the line between two
        Button on = at(x, y, 0, false, keyboard ? CORE : 1);
        if (on == null) on = at(x, y, reach, true);
        return on != null ? on : at(x, y, 0, false);
    }

    private static final float CORE = .7f;

    private Button at(float x, float y, float reach, boolean leaning) {
        return at(x, y, reach, leaning, 1);
    }

    private Button at(float x, float y, float reach, boolean leaning, float part) {
        Button best = null;
        float near = Float.MAX_VALUE, zone = falling() ? FAR : NEAR;
        for (Button b : buttons) {
            if (!b.on && !editing) continue;
            float dx = x - b.x * getWidth() - (leaning ? b.leanX * dp : 0), dy = y - b.y * getHeight() - (leaning ? b.leanY * dp : 0);
            float aside = Math.abs(dx) - (b.half() - b.size / 2) * dp; // past the round end of a long key
            float d = (float) Math.hypot(Math.max(0, aside), dy);
            // Glass has no edges to feel, so a finger a little off still gets the nearest key; not the two that end a game
            d -= b.size * dp / 2 * (ends(b) ? 1 : part);
            if (leaning && keyboard && b.id.equals("soft")) d += YIELD * dp;
            if (d < (editing || ends(b) || reach == 0 || SystemClock.uptimeMillis() - pressed > IDLE ? reach : zone) * dp && d < near) {
                if (editing && b == picked && d < 0) return b; // it is drawn over the others
                near = d;
                best = b;
            }
        }
        return best;
    }

    /**
     * Hands stray on glass. The picture stays, for a moving one makes players look at it, but the line between two keys
     * follows the finger slowly, with a pull back to the middle.
     */
    private void lean(Button b, float x, float y) {
        if (ends(b)) return;
        float dx = x / dp - b.x * getWidth() / dp, dy = y / dp - b.y * getHeight() / dp, flat = b.half() - b.size / 2;
        dx = dx > 0 ? Math.max(0, dx - flat) : Math.min(0, dx + flat); // along a long key any spot is as good
        b.leanX = b.leanX * .87f + dx * .1f;
        b.leanY = b.leanY * .87f + dy * .1f;
        float far = (float) Math.hypot(b.leanX, b.leanY);
        if (far > 30) {
            b.leanX *= 30 / far;
            b.leanY *= 30 / far;
        }
    }

    private void straighten() {
        for (Button b : buttons) b.leanX = b.leanY = 0;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        if (placing) {
            placeHands(e);
            return true;
        }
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
            if (touches != null) {
                Button drawn = at(e.getX(i), e.getY(i), 0, false);
                touches.down(this, e, i, b, drawn != null ? drawn : at(e.getX(i), e.getY(i), 7, false));
            }
            if (b == null && peek) reveal(); // lost them
            if (b == null) return action != MotionEvent.ACTION_DOWN; // a first touch beside the buttons is for the game
            if (!ends(b) && !falling() && !plain(b, e.getX(i), e.getY(i))) taps.put(e.getPointerId(i), new float[]{e.getX(i), e.getY(i), e.getEventTime()});
            pressed = SystemClock.uptimeMillis();
            lately[latest] = pressed;
            latest = (latest + 1) % lately.length;
            if (b.id.equals("retry")) retried = pressed;
            lean(b, e.getX(i), e.getY(i));
            hold(e.getPointerId(i), b);
        } else if (action == MotionEvent.ACTION_MOVE) {
            for (int i = 0; i < e.getPointerCount(); i++) {
                int finger = e.getPointerId(i);
                Button was = held.get(finger);
                if (was == null || !was.slides()) continue;
                Button now = at(e.getX(i), e.getY(i), 0);
                // ↓ lies between ← and →: crossing it on the way is no soft drop
                if (now != null && now != was && now.slides() && !now.id.equals("soft")) {
                    if (touches != null) touches.slid(e, i, now);
                    hold(finger, now);
                }
            }
        } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP) {
            if (touches != null) touches.up(e, e.getActionIndex());
            int i = e.getActionIndex();
            hold(e.getPointerId(i), null);
            float[] from = taps.get(e.getPointerId(i));
            taps.remove(e.getPointerId(i));
            if (from != null && e.getEventTime() - (long) from[2] < TAP && Math.hypot(e.getX(i) - from[0], e.getY(i) - from[1]) < 16 * dp)
                listener.tap(from[0], from[1], (long) from[2], e.getEventTime());
        } else if (action == MotionEvent.ACTION_CANCEL) {
            if (touches != null) touches.cancelled(e);
            releaseAll();
        }
        return true;
    }

    private static final int TAP = 400;

    private void hold(int finger, Button b) {
        Button was = held.get(finger);
        if (b == null) held.remove(finger);
        else held.put(finger, b);
        if (was != null) {
            was.left = SystemClock.uptimeMillis();
            press(was.key, -1);
        }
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
        taps.clear();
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
                    picked.x = (x + grabX) / getWidth();
                    picked.y = (y + grabY) / getHeight();
                    inside(picked);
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
        if (editing || placing || fitting != null) c.drawColor(0x99060504);
        for (int i = 0; i < hands.size(); i++) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(0xAAF57206);
            c.drawCircle(hands.valueAt(i)[0], hands.valueAt(i)[1], 30 * dp, paint);
        }
        boolean fading = false;
        for (Button b : buttons) if (b != picked) fading |= draw(c, b);
        if (picked != null) fading |= draw(c, picked);
        if (fading) postInvalidateOnAnimation();
        else if (peek && shown > SystemClock.uptimeMillis()) postInvalidateDelayed(shown - SystemClock.uptimeMillis() + 1);
    }

    /** True while it is about to look different by itself. */
    private boolean draw(Canvas c, Button b) {
        if (!b.on && !editing) return false;
        float m = seen(b);
        if (m == 0) return false;
        boolean clear = silent(b), down = !clear && held.indexOfValue(b) >= 0;
        boolean fading = m < 1 || peek && !clear && held.indexOfValue(b) < 0 && SystemClock.uptimeMillis() - b.left < FADE;
        float cx = b.x * getWidth(), cy = b.y * getHeight(), r = b.size * dp / 2;
        float a = editing ? (b.on ? 1 : .35f) : opacity;
        box.set(cx - b.half() * dp, cy - r, cx + b.half() * dp, cy + r);
        float round = r * .62f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(down ? tint(0xFFF57206, Math.min(1, a + .35f)) : tint(0xFF1C1712, a * m * (clear ? .4f : 1)));
        c.drawRoundRect(box, round, round, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth((b == picked ? 3 : 1.5f) * dp);
        paint.setColor(b == picked ? 0xFFFF9A3C : tint(0xFFFFECD6, a * .45f * m));
        c.drawRoundRect(box, round, round, paint);
        float ink = clear ? .6f * m : m;
        paint.setColor(tint(0xFFFFFFFF, Math.min(1, a + .3f) * ink));
        // The key's own name in small below the picture, as on a keyboard
        boolean named = keyboard && !b.slides() && !b.id.equals("esc") && !b.id.equals("retry");
        icon(c, b, cx, named ? cy - r * .16f : cy, r * (named ? .36f : b.ratio > 1 ? .5f : .42f));
        if (named) {
            paint.setStyle(Paint.Style.FILL);
            paint.setTextSize(r * .3f);
            paint.setColor(tint(0xFFFFFFFF, Math.min(1, a + .1f) * ink));
            c.drawText(b.key.label, cx, cy + r * .74f, paint);
        }
        return fading;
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
