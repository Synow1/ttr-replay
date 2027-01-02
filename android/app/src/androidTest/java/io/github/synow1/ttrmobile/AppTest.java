package io.github.synow1.ttrmobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.WebView;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleCallback;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** The app as a player uses it, with real touches. TETR.IO itself is replaced by a page that writes down what it gets. */
@RunWith(AndroidJUnit4.class)
public class AppTest {
    private static final String PAGE = "<!DOCTYPE html><meta name=viewport content='width=device-width,initial-scale=1,user-scalable=0,maximum-scale=1,minimum-scale=1'>"
        + "<body style='margin:0;background:#123;color:#fff;font:20px monospace'><div id=o></div><script>log=[];"
        + "for(const t of ['keydown','keyup'])addEventListener(t,e=>{e.preventDefault();log.push((t=='keydown'?'+':'-')+e.code+(e.isTrusted?'':'?')+(e.repeat?'r':''));show()});"
        + "taps=0;addEventListener('pointerdown',()=>{taps++;show()});"
        + "function show(){o.textContent=innerWidth+'x'+innerHeight+' taps '+taps+' '+log.join(' ')}show();addEventListener('resize',show)</script>";

    private final Instrumentation in = InstrumentationRegistry.getInstrumentation();
    private final UiAutomation ui = in.getUiAutomation();
    private MainActivity app;

    @Before
    public void start() {
        in.getTargetContext().getSharedPreferences("app", 0).edit().clear().putBoolean("told", true).commit();
        MainActivity.testPage = PAGE;
        app = (MainActivity) in.startActivitySync(new Intent(in.getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @After
    public void stop() {
        in.runOnMainSync(app::finish);
        SystemClock.sleep(1000);
    }

    private String js(WebView w, String code) throws Exception {
        AtomicReference<String> r = new AtomicReference<>();
        CountDownLatch l = new CountDownLatch(1);
        in.runOnMainSync(() -> w.evaluateJavascript(code, v -> {
            r.set(v);
            l.countDown();
        }));
        assertTrue("no answer to " + code, l.await(20, TimeUnit.SECONDS));
        return r.get();
    }

    private void until(WebView w, String code, int seconds) throws Exception {
        for (int i = 0; i < seconds * 2; i++) {
            if ("true".equals(js(w, "!!(" + code + ")"))) return;
            SystemClock.sleep(500);
        }
        throw new AssertionError("never true: " + code + " in " + js(w, "location.href+' '+document.readyState+' '+(document.body?document.body.innerText.slice(0,200):'')"));
    }

    private void shot(String name) throws Exception {
        SystemClock.sleep(700);
        File f = new File(in.getTargetContext().getExternalFilesDir(null), name + ".png");
        try (FileOutputStream o = new FileOutputStream(f)) {
            ui.takeScreenshot().compress(Bitmap.CompressFormat.PNG, 90, o);
        }
    }

    /** One touch event; fingers are given as x, y pairs. */
    private long t0;

    private void touch(int action, float... xy) {
        long now = SystemClock.uptimeMillis();
        if (action == MotionEvent.ACTION_DOWN) t0 = now;
        int n = xy.length / 2;
        MotionEvent.PointerProperties[] ids = new MotionEvent.PointerProperties[n];
        MotionEvent.PointerCoords[] at = new MotionEvent.PointerCoords[n];
        for (int i = 0; i < n; i++) {
            ids[i] = new MotionEvent.PointerProperties();
            ids[i].id = i;
            ids[i].toolType = MotionEvent.TOOL_TYPE_FINGER;
            at[i] = new MotionEvent.PointerCoords();
            at[i].x = xy[i * 2];
            at[i].y = xy[i * 2 + 1];
            at[i].pressure = at[i].size = 1;
        }
        MotionEvent e = MotionEvent.obtain(t0, now, action, n, ids, at, 0, 0, 1, 1, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        assertTrue(ui.injectInputEvent(e, true));
        e.recycle();
        SystemClock.sleep(60);
    }

    private float[] middle(String id) {
        int[] o = new int[2];
        app.pad.getLocationOnScreen(o);
        for (PadView.Button b : app.pad.buttons())
            if (b.id.equals(id)) return new float[]{o[0] + b.x * app.pad.getWidth(), o[1] + b.y * app.pad.getHeight()};
        throw new AssertionError(id);
    }

    private void apart() {
        float dp = app.getResources().getDisplayMetrics().density, w = app.pad.getWidth() / dp, h = app.pad.getHeight() / dp;
        for (PadView.Button a : app.pad.buttons()) {
            assertTrue(a.id + " leaves the screen", a.x * w >= a.half() && a.x * w <= w - a.half() && a.y * h >= a.size / 2 && a.y * h <= h - a.size / 2);
            for (PadView.Button b : app.pad.buttons())
                if (a != b) assertTrue(a.id + " lies on " + b.id, Math.abs(a.x - b.x) * w >= a.half() + b.half() || Math.abs(a.y - b.y) * h >= (a.size + b.size) / 2);
        }
    }

    private void openPlay(boolean tall) throws Exception {
        app.prefs.edit().putBoolean("tall", tall).commit();
        in.runOnMainSync(() -> app.play(null));
        SystemClock.sleep(3500);
        until(app.game, "window.log", 20);
        assertEquals(tall, app.pad.getHeight() > app.pad.getWidth());
    }

    private String log() throws Exception {
        SystemClock.sleep(200);
        return js(app.game, "log.splice(0).join(' ')").replace("\"", "");
    }

    @Test
    public void keyboard() throws Exception {
        openPlay(false);
        assertTrue("an earlier player lost the keyboard", app.pad.keyboard);
        shot("play_wide");
        // Every button, as the key TETR.IO expects by default
        String[][] all = {{"left", "ArrowLeft"}, {"right", "ArrowRight"}, {"soft", "ArrowDown"}, {"hold", "KeyC"}, {"hard", "Space"},
            {"cw", "ArrowUp"}, {"ccw", "KeyZ"}, {"flip", "KeyA"}, {"esc", "Escape"}, {"retry", "KeyR"}};
        for (String[] b : all) {
            float[] p = middle(b[0]);
            touch(MotionEvent.ACTION_DOWN, p);
            touch(MotionEvent.ACTION_UP, p);
            assertEquals("+" + b[1] + " -" + b[1], log());
        }
        assertFalse(app.pad.button("cw2").on); // turns the same way as the arrow
        // Holding a move while turning and dropping
        float[] l = middle("left"), r = middle("right"), cw = middle("cw"), soft = middle("soft"), space = middle("hard");
        int second = 1 << MotionEvent.ACTION_POINTER_INDEX_SHIFT;
        touch(MotionEvent.ACTION_DOWN, l);
        touch(MotionEvent.ACTION_POINTER_DOWN | second, l[0], l[1], cw[0], cw[1]);
        touch(MotionEvent.ACTION_POINTER_UP | second, l[0], l[1], cw[0], cw[1]);
        // and sliding over to the other side, across the soft drop key
        touch(MotionEvent.ACTION_MOVE, soft);
        touch(MotionEvent.ACTION_MOVE, r);
        touch(MotionEvent.ACTION_UP, r);
        assertEquals("+ArrowLeft +ArrowUp -ArrowUp -ArrowLeft +ArrowRight -ArrowRight", log());
        // The space bar works along its whole length, and no button lies on another
        for (int side : new int[]{-1, 1}) {
            float[] end = {space[0] + side * 75 * app.getResources().getDisplayMetrics().density, space[1]};
            touch(MotionEvent.ACTION_DOWN, end);
            touch(MotionEvent.ACTION_UP, end);
            assertEquals("+Space -Space", log());
        }
        apart();
        // Beside the buttons the game gets the touch, even with a button pressed after it
        float mx = app.pad.getWidth() / 2f, my = app.pad.getHeight() / 2f;
        int before = Integer.parseInt(js(app.game, "taps")); // Space, with too few presses before it to be play
        touch(MotionEvent.ACTION_DOWN, mx, my);
        touch(MotionEvent.ACTION_POINTER_DOWN | second, mx, my, cw[0], cw[1]);
        touch(MotionEvent.ACTION_POINTER_UP | second, mx, my, cw[0], cw[1]);
        touch(MotionEvent.ACTION_UP, mx, my);
        assertEquals("+ArrowUp -ArrowUp", log());
        assertEquals(before + 1, Integer.parseInt(js(app.game, "taps")));
        // Leaving lets go of what is held
        touch(MotionEvent.ACTION_DOWN, l);
        in.runOnMainSync(app::leave);
        touch(MotionEvent.ACTION_UP, l);
        in.runOnMainSync(() -> app.play(null));
        SystemClock.sleep(2500);
        assertEquals("+ArrowLeft -ArrowLeft", log());
    }

    /** Someone new is asked how they play and has the two thumbs until then; who had the keyboard before keeps it. */
    @Test
    public void first() throws Exception {
        app.prefs.edit().remove("told").commit();
        openPlay(false);
        assertFalse(app.pad.keyboard);
        shot("first");
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "키보드처럼")));
        assertTrue(app.pad.keyboard && app.prefs.getBoolean("keyboard", false));
        assertFalse("the question stayed open", app.menu.close());
        in.runOnMainSync(app::leave);
        openPlay(false);
        assertFalse("asked again", app.menu.close());
        // The menu loads the game anew without a detour
        js(app.game, "window.mark=1");
        in.runOnMainSync(app::back);
        shot("menu_first");
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "테트리오 새로고침")));
        answer(false);
        assertEquals("loaded without a yes", "1", js(app.game, "window.mark"));
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "테트리오 새로고침")));
        answer(true);
        until(app.game, "window.log&&!window.mark", 20);
    }

    /** The layout for two thumbs. */
    @Test
    public void thumbs() throws Exception {
        app.prefs.edit().putBoolean("keyboard", false).commit();
        openPlay(false);
        shot("play_wide_thumbs");
        String[][] all = {{"left", "ArrowLeft"}, {"right", "ArrowRight"}, {"soft", "ArrowDown"}, {"hold", "KeyC"}, {"hard", "Space"},
            {"cw", "ArrowUp"}, {"ccw", "KeyZ"}, {"flip", "KeyA"}, {"esc", "Escape"}, {"retry", "KeyR"}};
        for (String[] b : all) {
            float[] p = middle(b[0]);
            touch(MotionEvent.ACTION_DOWN, p);
            touch(MotionEvent.ACTION_UP, p);
            assertEquals("+" + b[1] + " -" + b[1], log());
        }
        apart();
        // The board in the middle is left alone, and moving is the left thumb's work alone
        float dp = app.getResources().getDisplayMetrics().density, w = app.pad.getWidth() / dp;
        for (PadView.Button b : app.pad.buttons())
            if (b.on) assertTrue(b.id + " lies on the board", b.x * w + b.half() < w * .35 || b.x * w - b.half() > w * .65);
        // Left held, over to the right without lifting, while the other thumb turns and drops
        float[] l = middle("left"), r = middle("right"), cw = middle("cw"), drop = middle("hard");
        int second = 1 << MotionEvent.ACTION_POINTER_INDEX_SHIFT;
        touch(MotionEvent.ACTION_DOWN, l);
        touch(MotionEvent.ACTION_POINTER_DOWN | second, l[0], l[1], cw[0], cw[1]);
        touch(MotionEvent.ACTION_POINTER_UP | second, l[0], l[1], cw[0], cw[1]);
        touch(MotionEvent.ACTION_MOVE, r);
        touch(MotionEvent.ACTION_POINTER_DOWN | second, r[0], r[1], drop[0], drop[1]);
        touch(MotionEvent.ACTION_POINTER_UP | second, r[0], r[1], drop[0], drop[1]);
        touch(MotionEvent.ACTION_UP, r);
        assertEquals("+ArrowLeft +ArrowUp -ArrowUp -ArrowLeft +ArrowRight +Space -Space -ArrowRight", log());
        // The menu changes to the keyboard and back, and each keeps its own places
        in.runOnMainSync(app::back);
        SystemClock.sleep(500);
        in.runOnMainSync(() -> tapText(app.play, "치는 방식"));
        assertTrue(app.pad.keyboard);
        shot("menu_wide");
        assertTrue(middle("left")[0] > app.pad.getWidth() / 2f);
        in.runOnMainSync(() -> tapText(app.play, "치는 방식"));
        assertFalse(app.pad.keyboard);
        assertEquals(l[0], middle("left")[0], 1);
    }

    /** Each finger shows where its key goes, and the keys are there afterwards. */
    @Test
    public void fingers() throws Exception {
        openPlay(false);
        float w = app.pad.getWidth(), h = app.pad.getHeight(), dp = app.getResources().getDisplayMetrics().density;
        in.runOnMainSync(app::back);
        SystemClock.sleep(500);
        in.runOnMainSync(() -> tapText(app.play, "손가락에 맞추기"));
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "하나씩 하기")));
        SystemClock.sleep(500);
        // in the order asked: A Z C, space, ← ↓ →; the last one, ↑, is left out
        String[] ids = {"flip", "ccw", "hold", "hard", "left", "soft", "right"};
        String[] keys = {"KeyA", "KeyZ", "KeyC", "Space", "ArrowLeft", "ArrowDown", "ArrowRight"};
        float[][] at = {{.05f, .66f}, {.13f, .5f}, {.31f, .5f}, {.4f, .87f}, {.72f, .55f}, {.82f, .45f}, {.92f, .55f}};
        for (int i = 0; i < ids.length; i++) {
            touch(MotionEvent.ACTION_DOWN, at[i][0] * w, at[i][1] * h);
            touch(MotionEvent.ACTION_UP, at[i][0] * w, at[i][1] * h);
            if (i == 3) shot("fingers_half");
        }
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "안 씀")));
        shot("fingers");
        assertEquals("placing presses nothing", "", log());
        for (int i = 0; i < ids.length; i++) {
            PadView.Button b = app.pad.button(ids[i]);
            assertTrue(b.on);
            assertEquals(ids[i], at[i][0] * w, b.x * w, 3 * dp);
            assertEquals(ids[i], at[i][1] * h, b.y * h, 3 * dp);
            for (int j = 0; j < i; j++) {
                PadView.Button o = app.pad.button(ids[j]);
                assertTrue(b.id + " lies on " + o.id, Math.abs(b.x - o.x) * w / dp >= b.half() + o.half() || Math.abs(b.y - o.y) * h / dp >= (b.size + o.size) / 2);
            }
            // straight on it, and a little below its edge where nothing else is nearer
            touch(MotionEvent.ACTION_DOWN, at[i][0] * w, at[i][1] * h);
            touch(MotionEvent.ACTION_UP, at[i][0] * w, at[i][1] * h);
            assertEquals("+" + keys[i] + " -" + keys[i], log());
        }
        PadView.Button z = app.pad.button("ccw");
        float below = z.y * h + (z.size / 2 + 15) * dp;
        touch(MotionEvent.ACTION_DOWN, z.x * w, below);
        touch(MotionEvent.ACTION_UP, z.x * w, below);
        assertEquals("+KeyZ -KeyZ", log());
        assertFalse(app.pad.button("cw").on);
        assertFalse(app.pad.button("cw2").on);
        // Three fingers of both hands at once
        float[] four = {at[4][0] * w, at[4][1] * h, at[1][0] * w, at[1][1] * h, at[3][0] * w, at[3][1] * h};
        int one = MotionEvent.ACTION_POINTER_INDEX_SHIFT;
        touch(MotionEvent.ACTION_DOWN, four[0], four[1]);
        touch(MotionEvent.ACTION_POINTER_DOWN | 1 << one, four[0], four[1], four[2], four[3]);
        touch(MotionEvent.ACTION_POINTER_DOWN | 2 << one, four);
        touch(MotionEvent.ACTION_POINTER_UP | 2 << one, four);
        touch(MotionEvent.ACTION_POINTER_UP | 1 << one, four[0], four[1], four[2], four[3]);
        touch(MotionEvent.ACTION_UP, four[0], four[1]);
        assertEquals("+ArrowLeft +KeyZ +Space -Space -KeyZ -ArrowLeft", log());
        // Giving up halfway leaves everything as it was
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> tapText(app.play, "손가락에 맞추기"));
        SystemClock.sleep(300);
        touch(MotionEvent.ACTION_DOWN, w / 2, h / 2);
        touch(MotionEvent.ACTION_UP, w / 2, h / 2);
        in.runOnMainSync(app::back);
        assertTrue(app.playing());
        assertEquals(at[1][0], app.pad.button("ccw").x, .01);
        assertTrue(app.pad.button("right").on);
    }

    /** Puts the fingers down one after another and leaves them there. */
    private float[] lay(float[][] at) {
        float w = app.pad.getWidth(), h = app.pad.getHeight();
        float[] all = new float[at.length * 2];
        for (int i = 0; i < at.length; i++) {
            all[i * 2] = at[i][0] * w;
            all[i * 2 + 1] = at[i][1] * h;
            touch(i == 0 ? MotionEvent.ACTION_DOWN : MotionEvent.ACTION_POINTER_DOWN | i << MotionEvent.ACTION_POINTER_INDEX_SHIFT, java.util.Arrays.copyOf(all, i * 2 + 2));
        }
        return all;
    }

    private void lift(float[] all) {
        for (int i = all.length / 2 - 1; i >= 0; i--)
            touch(i == 0 ? MotionEvent.ACTION_UP : MotionEvent.ACTION_POINTER_UP | i << MotionEvent.ACTION_POINTER_INDEX_SHIFT, java.util.Arrays.copyOf(all, i * 2 + 2));
    }

    /** Both hands laid down at once, in any order: every finger finds its own key under it. */
    @Test
    public void hands() throws Exception {
        openPlay(false);
        float w = app.pad.getWidth(), h = app.pad.getHeight(), dp = app.getResources().getDisplayMetrics().density;
        String[] ids = {"soft", "hold", "flip", "right", "hard", "ccw", "left", null}; // the eighth only rests
        float[][] eight = {{.82f, .45f}, {.31f, .5f}, {.05f, .8f}, {.92f, .55f}, {.36f, .87f}, {.13f, .5f}, {.72f, .55f}, {.22f, .42f}};
        // six: only two fingers and the thumb on the left; seven, with the thumb under the hand, left of the first finger
        float[][] six = {{.82f, .45f}, {.31f, .5f}, {.92f, .55f}, {.36f, .87f}, {.13f, .5f}, {.72f, .55f}};
        String[] ids6 = {"soft", "hold", "right", "hard", "ccw", "left"};
        float[][] under = java.util.Arrays.copyOf(eight, 7);
        under[4] = new float[]{.27f, .88f};
        for (int round = 0; round < 3; round++) {
            float[][] at = round == 0 ? eight : round == 1 ? six : under;
            String[] id = round == 1 ? ids6 : java.util.Arrays.copyOf(ids, at.length);
            in.runOnMainSync(app::back);
            SystemClock.sleep(300);
            in.runOnMainSync(() -> tapText(app.play, "손가락에 맞추기"));
            SystemClock.sleep(300);
            float[] down = lay(at);
            if (round == 0) shot("hands_down");
            else SystemClock.sleep(900);
            lift(down);
            shot("hands_" + round);
            assertEquals("laying the hands down presses nothing", "", log());
            for (int i = 0; i < id.length; i++) {
                if (id[i] == null) continue;
                PadView.Button b = app.pad.button(id[i]);
                assertTrue(b.id, b.on);
                assertTrue(b.id + " is not under its finger", Math.abs(b.x - at[i][0]) * w / dp <= b.half() && Math.abs(b.y - at[i][1]) * h / dp <= b.size / 2);
            }
            assertTrue(app.pad.button("flip").on);
            assertTrue(app.pad.button("cw").on);
            assertTrue(app.pad.button("cw").y < app.pad.button("soft").y);
            assertFalse(app.pad.button("cw2").on);
        }
        // Too few fingers change nothing yet
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> tapText(app.play, "손가락에 맞추기"));
        SystemClock.sleep(300);
        float[] few = lay(new float[][]{{.1f, .5f}, {.2f, .5f}, {.8f, .5f}});
        SystemClock.sleep(900);
        lift(few);
        in.runOnMainSync(app::back);
        PadView.Button z = app.pad.button("ccw");
        assertEquals(.13f, z.x, .02);
        // Buttons stay where they are, and well beside one still counts as it
        float x = z.x, y = z.y;
        // Nobody has played for a while: beside a button the touch is for TETR.IO's own menus
        SystemClock.sleep(4500);
        String taps = js(app.game, "taps");
        float[] beside = {x * w, y * h + (z.size / 2 + 20) * dp};
        touch(MotionEvent.ACTION_DOWN, beside);
        touch(MotionEvent.ACTION_UP, beside);
        SystemClock.sleep(500);
        assertEquals("", log());
        assertEquals(Integer.parseInt(taps) + 1, Integer.parseInt(js(app.game, "taps")));
        tap(x * w, y * h, "KeyZ");
        for (int i = 0; i < 5; i++) {
            touch(MotionEvent.ACTION_DOWN, x * w, y * h + (z.size / 2 + 35) * dp);
            touch(MotionEvent.ACTION_UP, x * w, y * h + (z.size / 2 + 35) * dp);
            assertEquals("+KeyZ -KeyZ", log());
        }
        // Between Z and hold, a little on hold's side, is Z once the hand has strayed there; what is drawn stays hold
        in.runOnMainSync(() -> app.pad.setEditing(false));
        PadView.Button c = app.pad.button("hold");
        float mid = (x + c.x) / 2 * w + 4 * dp, edge = c.x * w - (c.size / 2 - 3) * dp;
        tap(mid, y * h, "KeyC");
        for (int i = 0; i < 20; i++) tap(x * w + (z.size / 2 + 25) * dp, y * h, "KeyZ");
        tap(mid, y * h, "KeyZ");
        tap(edge, c.y * h, "KeyC");
        for (int i = 0; i < 40; i++) tap(x * w, y * h, "KeyZ");
        tap(mid, y * h, "KeyC"); // back in the middle, it forgets
        assertEquals(x, z.x, 0);
        assertEquals(y, z.y, 0);
        // Keys side by side, both fingers a little to the left: the one for hold lands on the rim of Z
        float s = z.size * dp, side = x * w + 1.05f * s, rim = x * w + s / 2 - 3 * dp;
        in.runOnMainSync(() -> {
            c.size = z.size;
            c.x = side / w;
            c.y = y;
        });
        for (int i = 0; i < 40; i++) tap(side, y * h, "KeyC");
        tap(rim, y * h, "KeyZ");
        for (int i = 0; i < 20; i++) {
            tap(side - .35f * s, y * h, "KeyC");
            tap(x * w - .35f * s, y * h, "KeyZ");
        }
        tap(rim, y * h, "KeyC");
        tap(x * w + .3f * s, y * h, "KeyZ"); // the inner part is always its own
        in.runOnMainSync(() -> app.pad.keyboard = false); // two thumbs look where they press
        tap(rim, y * h, "KeyZ");
        in.runOnMainSync(() -> app.pad.keyboard = true);
        // While pieces fall a key reaches further than otherwise
        float far = x * w - (z.size / 2 + 50) * dp;
        for (int i = 0; i < 40; i++) tap(x * w, y * h, "KeyZ");
        SystemClock.sleep(2700);
        touch(MotionEvent.ACTION_DOWN, far, y * h);
        touch(MotionEvent.ACTION_UP, far, y * h);
        assertEquals("", log());
        for (int i = 0; i < 5; i++) {
            touch(MotionEvent.ACTION_DOWN, x * w, y * h);
            touch(MotionEvent.ACTION_UP, x * w, y * h);
        }
        log();
        tap(far, y * h, "KeyZ");
        // Just below the middle between ↑ and ↓ is still ↑, for the one who plays with a finger for each key
        PadView.Button up = app.pad.button("cw"), down = app.pad.button("soft");
        float ux = .5f * w, uy = .28f * h, gap = 1.1f * s, line = uy + gap / 2;
        in.runOnMainSync(() -> {
            app.pad.setEditing(true);
            app.pad.setEditing(false); // forgets where the fingers were
            up.size = down.size = z.size;
            up.x = down.x = .5f;
            up.y = uy / h;
            down.y = (uy + gap) / h;
        });
        tap(ux, line + 3 * dp, "ArrowUp");
        tap(ux, line + 8 * dp, "ArrowDown");
        in.runOnMainSync(() -> app.pad.keyboard = false);
        tap(ux, line + 3 * dp, "ArrowDown");
        in.runOnMainSync(() -> app.pad.keyboard = true);
    }

    private void tap(float x, float y, String key) throws Exception {
        touch(MotionEvent.ACTION_DOWN, x, y);
        touch(MotionEvent.ACTION_UP, x, y);
        assertEquals("+" + key + " -" + key, log());
    }

    /** Arrangements kept by name, the one before the last change, and codes to keep them outside. */
    @Test
    public void setups() throws Exception {
        openPlay(false);
        float w = app.pad.getWidth(), h = app.pad.getHeight();
        float x0 = app.pad.button("ccw").x;
        assertFalse(app.pad.hasPrevious());
        // Kept through the menu
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "저장·공유")));
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "지금 배치 저장")));
        shot("setups_name");
        in.runOnMainSync(() -> app.menu.dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).performClick());
        SystemClock.sleep(500);
        assertEquals(java.util.Collections.singletonList("배치 1"), app.pad.setups());
        assertTrue(app.pad.isNow(0));
        in.runOnMainSync(app::back);
        // Both hands move everything
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> tapText(app.play, "손가락에 맞추기"));
        SystemClock.sleep(300);
        float[] down = lay(new float[][]{{.13f, .5f}, {.31f, .5f}, {.36f, .87f}, {.72f, .55f}, {.82f, .45f}, {.92f, .55f}});
        SystemClock.sleep(900);
        lift(down);
        assertEquals(.13f, app.pad.button("ccw").x, .02);
        assertFalse(app.pad.isNow(0));
        // ... and the one before is still there, back and forth
        in.runOnMainSync(app.pad::previous);
        assertEquals(x0, app.pad.button("ccw").x, .001);
        in.runOnMainSync(app.pad::previous);
        assertEquals(.13f, app.pad.button("ccw").x, .02);
        // The same name does not replace what is there
        in.runOnMainSync(() -> app.pad.keep("배치 1"));
        assertEquals(java.util.Arrays.asList("배치 1", "배치 1 (2)"), app.pad.setups());
        in.runOnMainSync(() -> app.pad.use(0));
        assertEquals(x0, app.pad.button("ccw").x, .001);
        // Looking at the arrangement without a change is no change; moving one is
        String was = app.prefs.getString("previous", "");
        for (int round = 0; round < 2; round++) {
            in.runOnMainSync(app::back);
            in.runOnMainSync(() -> tapText(app.play, "직접 옮기기"));
            SystemClock.sleep(300);
            if (round == 1) {
                float[] l = middle("left");
                touch(MotionEvent.ACTION_DOWN, l);
                touch(MotionEvent.ACTION_MOVE, l[0] - 80, l[1] - 80);
                touch(MotionEvent.ACTION_UP, l[0] - 80, l[1] - 80);
            }
            in.runOnMainSync(app::back);
            assertEquals(round == 0, was.equals(app.prefs.getString("previous", "")));
        }
        in.runOnMainSync(app.pad::previous);
        assertTrue(app.pad.isNow(0));
        // The other shape is a part of it too
        in.runOnMainSync(() -> app.pad.setKeyboard(false));
        in.runOnMainSync(() -> app.pad.use(1));
        assertTrue(app.pad.keyboard);
        // Out and in again as text
        String code = app.pad.code(1);
        in.runOnMainSync(() -> {
            app.pad.forget(1);
            assertFalse(app.pad.paste("hello"));
            assertFalse(app.pad.paste("TTRKEYS:e30="));
            assertFalse(app.pad.paste("TTRKEYS:%%%"));
            assertEquals(1, app.pad.setups().size());
            assertTrue(app.pad.paste("내 키 " + code + " 끝"));
        });
        assertEquals(java.util.Arrays.asList("배치 1", "배치 1 (2)"), app.pad.setups());
        in.runOnMainSync(() -> app.pad.use(0));
        in.runOnMainSync(() -> app.pad.use(1));
        assertEquals(.13f, app.pad.button("ccw").x, .02);
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> tapText(app.play, "저장·공유"));
        shot("setups");
        // A tap on a name is all it takes; the rest is behind the three dots
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "배치 1")));
        assertTrue(app.pad.isNow(0));
        assertFalse("the menu stayed open", app.menu.close());
        // Its name can change, but not to one that is taken
        in.runOnMainSync(() -> app.pad.rename(1, "리그"));
        assertEquals(java.util.Arrays.asList("배치 1", "리그"), app.pad.setups());
        in.runOnMainSync(() -> app.pad.rename(1, "배치 1"));
        assertEquals(java.util.Arrays.asList("배치 1", "배치 1 (2)"), app.pad.setups());
        // An arrangement without a name is not lost by switching between two that have one
        in.runOnMainSync(() -> {
            app.pad.scale(-1);
            app.pad.use(0);
            app.pad.use(1);
            app.pad.previous();
        });
        assertFalse(app.pad.isNow(0) || app.pad.isNow(1));
        // ... and the menu says which of the two it goes back to
        in.runOnMainSync(() -> {
            app.pad.use(0);
            app.pad.use(1);
            app.back();
            assertTrue(tapText(app.play, "저장·공유"));
            assertTrue(tapText(app.play, "저장 안 한 배치로 돌아가기"));
            assertFalse(app.pad.isNow(0) || app.pad.isNow(1));
            assertTrue(tapText(app.play, "바꾸기 전으로 되돌리기"));
            assertTrue(app.pad.isNow(1));
            app.back();
        });
        // Kept when the app is opened again
        in.runOnMainSync(app::recreate);
        SystemClock.sleep(1500);
        app = MainActivity.now;
        assertEquals(2, app.pad.setups().size());
    }

    /** What 1.13 wrote down is read as it was: nobody has to lay out the buttons again. */
    @Test
    public void migration() throws Exception {
        app.prefs.edit()
            .putString("keys_wide", "[{\"id\":\"ccw\",\"key\":\"S\",\"x\":0.2,\"y\":0.5,\"size\":60,\"on\":true},{\"id\":\"cw2\",\"key\":\"X\",\"x\":0.4,\"y\":0.5,\"size\":60,\"on\":false}]")
            .putString("setups", "[{\"name\":\"세팅 1\",\"pad\":\"{\\\"keyboard\\\":false}\"}]")
            .putString("stalls", "[{\"at\":1766600000000,\"who\":\"page\",\"ms\":1200}]").commit();
        openPlay(false);
        PadView.Button z = app.pad.button("ccw");
        assertEquals(.2f, z.x, .0001);
        assertEquals(60, z.size, 0);
        assertFalse(app.pad.button("cw2").on);
        float[] at = middle("ccw");
        tap(at[0], at[1], "KeyS");
        assertEquals(java.util.Collections.singletonList("세팅 1"), app.pad.setups());
        in.runOnMainSync(() -> app.pad.use(0));
        assertFalse(app.pad.keyboard);
        in.runOnMainSync(app.pad::previous);
        assertEquals(.2f, app.pad.button("ccw").x, .0001);
        // The log moves out of what is backed up
        assertTrue(app.stalls.all().size() >= 1);
        assertFalse(app.prefs.contains("stalls"));
        in.runOnMainSync(app.stalls::clear);
    }

    /** All buttons at once, larger and smaller, and the one picked is the one on top. */
    @Test
    public void scale() throws Exception {
        openPlay(false);
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> tapText(app.play, "직접 옮기기"));
        SystemClock.sleep(300);
        float z = app.pad.button("ccw").size, esc = app.pad.button("esc").size;
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "+")));
        assertEquals(z * 1.06f, app.pad.button("ccw").size, .01);
        assertEquals(esc, app.pad.button("esc").size, 0);
        float w = app.pad.getWidth() / app.getResources().getDisplayMetrics().density, h = app.pad.getHeight() / app.getResources().getDisplayMetrics().density;
        in.runOnMainSync(() -> {
            for (int i = 0; i < 40; i++) app.pad.scale(1);
        });
        for (PadView.Button b : app.pad.buttons()) {
            assertTrue(b.id, b.size <= 130);
            assertTrue(b.id + " leaves the screen", b.x * w >= b.half() - 1 && b.x * w <= w - b.half() + 1 && b.y * h >= b.size / 2 - 1 && b.y * h <= h - b.size / 2 + 1);
        }
        shot("scale");
        // ← and ↓ lie on each other now: near the edge of ← it is ↓ that is nearer, but ← was picked
        PadView.Button left = app.pad.button("left"), soft = app.pad.button("soft");
        in.runOnMainSync(() -> app.pad.pick(left));
        float lx = left.x, sx = soft.x;
        float[] at = middle("left");
        at[0] += (left.half() - 5) * app.getResources().getDisplayMetrics().density;
        touch(MotionEvent.ACTION_DOWN, at);
        touch(MotionEvent.ACTION_MOVE, at[0] - 60, at[1]);
        touch(MotionEvent.ACTION_UP, at[0] - 60, at[1]);
        assertTrue(left.x < lx);
        assertEquals(sx, soft.x, 0);
        in.runOnMainSync(app::back);
    }

    /** An arrangement from a friend is used only after a yes, and so are the first ones. */
    @Test
    public void given() throws Exception {
        openPlay(false);
        in.runOnMainSync(() -> {
            app.pad.setKeyboard(false);
            app.pad.keep("친구");
        });
        String code = app.pad.code(0);
        in.runOnMainSync(() -> {
            app.pad.forget(0);
            app.pad.setKeyboard(true);
            ((android.content.ClipboardManager) app.getSystemService(android.content.Context.CLIPBOARD_SERVICE)).setPrimaryClip(android.content.ClipData.newPlainText("", "여기 " + code));
            app.back();
            assertTrue(tapText(app.play, "저장·공유"));
            assertTrue(tapText(app.play, "코드 붙여넣기"));
        });
        SystemClock.sleep(500);
        shot("given");
        answer(false);
        assertEquals(java.util.Arrays.asList("친구"), app.pad.setups());
        assertTrue(app.pad.keyboard);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "코드 붙여넣기")));
        answer(true);
        assertTrue(app.pad.isNow(1) && !app.pad.keyboard);
        in.runOnMainSync(app.menu::close);
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "직접 옮기기")));
        float first = app.pad.button("ccw").size;
        in.runOnMainSync(() -> app.pad.scale(1));
        float larger = app.pad.button("ccw").size;
        assertTrue(larger > first);
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "기본 배치로")));
        answer(false);
        assertEquals(larger, app.pad.button("ccw").size, 0);
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "기본 배치로")));
        answer(true);
        assertEquals(first, app.pad.button("ccw").size, .01);
    }

    /** The small window: the game goes on as large as it was and unseen by it, the site is used meanwhile, and a tap brings it back. */
    @Test
    public void aside() throws Exception {
        app.prefs.edit().remove("peekX").remove("peekY").commit();
        for (boolean tall : new boolean[]{false, true}) {
            openPlay(tall);
            js(app.game, "window.n=0;window.mark=1;window.resized=0;addEventListener('resize',()=>resized++);(function f(){n++;requestAnimationFrame(f)})();0");
            String size = js(app.game, "innerWidth+'x'+innerHeight");
            in.runOnMainSync(app::back);
            shot(tall ? "aside_menu_tall" : "aside_menu");
            in.runOnMainSync(() -> assertTrue(tapText(app.play, "작은 창으로 두고 사이트 보기")));
            SystemClock.sleep(3000);
            assertTrue(app.peek.on && !app.playing());
            shot(tall ? "aside_tall" : "aside");
            // Seen, drawing, and of the same size
            assertEquals("\"visible\"", js(app.game, "document.visibilityState"));
            int before = Integer.parseInt(js(app.game, "n"));
            SystemClock.sleep(1000);
            assertTrue("the small game stands still", Integer.parseInt(js(app.game, "n")) - before > 5);
            assertEquals(size, js(app.game, "innerWidth+'x'+innerHeight"));
            assertEquals("0", js(app.game, "resized"));
            // The site beside it is used as always
            js(app.site, "location.hash='#/search';0");
            until(app.site, "document.querySelector('[data-page=search]')", 20);
            assertEquals("\"visible\"", js(app.site, "document.visibilityState"));
            // Pulled along, it does not open; what does not fit stays inside
            float[] at = small();
            drag(at[0], at[1], at[0] - 90, at[1] - 260);
            assertTrue(app.peek.on);
            float[] to = small();
            assertTrue("not pulled along", to[1] < at[1] - 150);
            shot(tall ? "aside_moved_tall" : "aside_moved");
            // Away and back, both go on
            in.runOnMainSync(() -> in.callActivityOnPause(app));
            in.runOnMainSync(() -> in.callActivityOnResume(app));
            SystemClock.sleep(500);
            assertEquals("\"visible\"", js(app.game, "document.visibilityState"));
            // Another address must not end the search
            in.runOnMainSync(() -> app.play("https://tetr.io/#R:abcdefgh12"));
            assertTrue(app.peek.on);
            to = small();
            touch(MotionEvent.ACTION_DOWN, to);
            touch(MotionEvent.ACTION_UP, to);
            SystemClock.sleep(3000);
            assertTrue(app.playing() && !app.peek.on);
            assertEquals("loaded anew", "1", js(app.game, "window.mark"));
            assertEquals(size, js(app.game, "innerWidth+'x'+innerHeight"));
            assertEquals(((android.view.View) app.play.getParent()).getWidth(), app.play.getWidth());
            assertEquals(android.view.View.VISIBLE, app.pad.getVisibility());
            shot(tall ? "aside_back_tall" : "aside_back");
        }
        // Closed, the game rests as it does after leaving
        in.runOnMainSync(app::aside);
        SystemClock.sleep(1500);
        in.runOnMainSync(app::leave);
        SystemClock.sleep(500);
        assertFalse(app.peek.on || app.playing());
        assertEquals("\"hidden\"", js(app.game, "document.visibilityState"));
        openPlay(false);
        assertEquals("1", js(app.game, "window.mark"));
    }

    /** The middle of the small window on the screen. */
    private float[] small() {
        int[] at = new int[2];
        app.play.getLocationOnScreen(at);
        float s = app.play.getScaleX();
        return new float[]{at[0] + app.game.getWidth() * s / 2, at[1] + app.game.getHeight() * s * .6f};
    }

    private void drag(float x, float y, float tx, float ty) {
        touch(MotionEvent.ACTION_DOWN, x, y);
        for (int i = 1; i <= 10; i++) touch(MotionEvent.ACTION_MOVE, x + (tx - x) * i / 10, y + (ty - y) * i / 10);
        touch(MotionEvent.ACTION_UP, tx, ty);
        SystemClock.sleep(400);
    }

    /** Messages are kept from popping up only while the game is played, and only after a yes; calls and sound go on. */
    @Test
    public void calm() throws Exception {
        android.app.NotificationManager all = app.getSystemService(android.app.NotificationManager.class);
        int free = android.app.NotificationManager.INTERRUPTION_FILTER_ALL, quiet = android.app.NotificationManager.INTERRUPTION_FILTER_PRIORITY;
        openPlay(false);
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "게임 중 알림")));
        SystemClock.sleep(500);
        shot("calm_ask");
        answer(false);
        assertFalse(app.calm.on());
        String who = app.getPackageName();
        try {
            shell("cmd notification allow_dnd " + who);
            SystemClock.sleep(1000);
            assertTrue(app.calm.allowed());
            assertFalse("on without a yes", app.calm.on());
            in.runOnMainSync(() -> assertTrue(tapText(app.play, "게임 중 알림")));
            SystemClock.sleep(1500);
            shot("calm_on");
            assertEquals(quiet, all.getCurrentInterruptionFilter());
            android.app.NotificationManager.Policy p = all.getConsolidatedNotificationPolicy();
            assertTrue(p.toString(), (p.suppressedVisualEffects & android.app.NotificationManager.Policy.SUPPRESSED_EFFECT_PEEK) != 0);
            int goOn = android.app.NotificationManager.Policy.PRIORITY_CATEGORY_CALLS | android.app.NotificationManager.Policy.PRIORITY_CATEGORY_ALARMS | android.app.NotificationManager.Policy.PRIORITY_CATEGORY_MEDIA;
            assertEquals(p.toString(), goOn, p.priorityCategories & goOn);
            assertEquals(p.toString(), 0, p.priorityCategories & (android.app.NotificationManager.Policy.PRIORITY_CATEGORY_MESSAGES | android.app.NotificationManager.Policy.PRIORITY_CATEGORY_CONVERSATIONS));
            // Out of the game, by the menu or to another app, everything is as before
            in.runOnMainSync(app::leave);
            SystemClock.sleep(1000);
            assertEquals(free, all.getCurrentInterruptionFilter());
            openPlay(false);
            SystemClock.sleep(1000);
            assertEquals(quiet, all.getCurrentInterruptionFilter());
            in.runOnMainSync(() -> in.callActivityOnPause(app));
            SystemClock.sleep(1000);
            assertEquals(free, all.getCurrentInterruptionFilter());
            in.runOnMainSync(() -> in.callActivityOnResume(app));
            SystemClock.sleep(1000);
            assertEquals(quiet, all.getCurrentInterruptionFilter());
            in.runOnMainSync(app::back);
            in.runOnMainSync(() -> assertTrue(tapText(app.play, "게임 중 알림")));
            SystemClock.sleep(1000);
            assertEquals(free, all.getCurrentInterruptionFilter());
            assertTrue("the rule stays behind", all.getAutomaticZenRules().isEmpty());
        } finally {
            shell("cmd notification disallow_dnd " + who);
        }
    }

    /** The menu says so when a hot phone has the game drawn less often. */
    @Test
    public void heat() throws Exception {
        openPlay(false);
        try {
            shell("cmd thermalservice override-status 3");
            for (int i = 0; i < 20 && !app.hot; i++) SystemClock.sleep(250);
            assertTrue(app.hot);
            in.runOnMainSync(() -> {
                app.back();
                assertTrue(tapText(app.play, "문제 해결"));
                assertTrue(tapText(app.play, "발열로 60Hz"));
            });
        } finally {
            shell("cmd thermalservice reset");
        }
    }

    /** The bar at the top is faint while keys are pressed, and a finger on it then does not take the buttons away. */
    @Test
    public void bar() throws Exception {
        openPlay(false);
        android.view.View handle = app.play.getChildAt(app.play.getChildCount() - 1);
        assertEquals(.8f, handle.getAlpha(), .01);
        float[] z = middle("ccw"), esc = middle("esc");
        tap(z[0], z[1], "KeyZ");
        SystemClock.sleep(500);
        assertEquals(.15f, handle.getAlpha(), .01);
        shot("faint");
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "≡")));
        assertFalse("the menu opened over a game", app.menu.close());
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "≡")));
        in.runOnMainSync(() -> assertTrue("the menu did not open", app.menu.close()));
        tap(z[0], z[1], "KeyZ");
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "버튼 숨기기")));
        assertEquals(android.view.View.VISIBLE, app.pad.getVisibility());
        tap(z[0], z[1], "KeyZ");
        tap(esc[0], esc[1], "Escape");
        SystemClock.sleep(500);
        assertEquals(.8f, handle.getAlpha(), .01);
        tap(z[0], z[1], "KeyZ");
        SystemClock.sleep(5000);
        assertEquals(.8f, handle.getAlpha(), .01);
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "버튼 숨기기")));
        assertEquals(android.view.View.GONE, app.pad.getVisibility());
    }

    /** With the keyboard up the buttons are out of the way, and afterwards they are where they were. */
    @Test
    public void typing() throws Exception {
        openPlay(false);
        float x = app.pad.button("ccw").x;
        android.view.View root = (android.view.View) app.play.getParent();
        // The system's own word, that there is no keyboard, must not come in between
        in.runOnMainSync(() -> app.getWindow().getDecorView().setOnApplyWindowInsetsListener((v, i) -> android.view.WindowInsets.CONSUMED));
        for (int ime : new int[]{600, 0}) {
            in.runOnMainSync(() -> root.dispatchApplyWindowInsets(new android.view.WindowInsets.Builder()
                .setInsets(android.view.WindowInsets.Type.ime(), android.graphics.Insets.of(0, 0, 0, ime)).build()));
            SystemClock.sleep(500);
            assertEquals(ime > 0 ? android.view.View.INVISIBLE : android.view.View.VISIBLE, app.pad.getVisibility());
            if (ime > 0) shot("typing");
        }
        assertTrue(app.prefs.getBoolean("pad", true));
        assertEquals(x, app.pad.button("ccw").x, 0);
        assertEquals(app.play.getHeight(), app.pad.getHeight());
        // Naming an arrangement never changed, with the keyboard up, keeps it as it was
        float size = app.pad.button("ccw").size;
        in.runOnMainSync(() -> {
            app.back();
            assertTrue(tapText(app.play, "저장·공유"));
            assertTrue(tapText(app.play, "지금 배치 저장"));
        });
        for (int ime : new int[]{600, 0}) {
            in.runOnMainSync(() -> root.dispatchApplyWindowInsets(new android.view.WindowInsets.Builder()
                .setInsets(android.view.WindowInsets.Type.ime(), android.graphics.Insets.of(0, 0, 0, ime)).build()));
            SystemClock.sleep(500);
            if (ime > 0) in.runOnMainSync(() -> app.menu.dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).performClick());
        }
        assertEquals(size, app.pad.button("ccw").size, .01);
        assertTrue(app.pad.isNow(0));
    }

    /** Standing still while being played is written down, with whose fault it was. */
    @Test
    public void stalls() throws Exception {
        openPlay(false);
        SystemClock.sleep(5000);
        in.runOnMainSync(app.stalls::clear);
        String busy = "var t=Date.now();while(Date.now()-t<1500);1";
        // Nobody plays: not worth a line
        in.runOnMainSync(() -> app.game.evaluateJavascript(busy, null));
        SystemClock.sleep(2500);
        assertEquals(0, app.stalls.all().size());
        float[] z = middle("ccw"), r = middle("retry");
        tap(r[0], r[1], "KeyR");
        for (String who : new String[]{"page", "app"}) {
            tap(z[0], z[1], "KeyZ");
            if (who.equals("page")) {
                js(app.game, "new Image().src='https://ads.example.com/a.png';new Image().src='https://tetr.io/b.png';0");
                SystemClock.sleep(300); // the app hears of them on another thread
                in.runOnMainSync(() -> app.game.evaluateJavascript(busy, null));
            }
            else in.runOnMainSync(() -> SystemClock.sleep(1500));
            SystemClock.sleep(3000);
            int found = 0;
            for (org.json.JSONObject o : app.stalls.all()) {
                android.util.Log.i("TTRTEST", "stall " + who + ": " + Stalls.line(o, false));
                if (o.getLong("ms") < 1000) continue; // the emulator has small ones of its own
                assertEquals(who, o.getString("who"));
                if (who.equals("page")) {
                    assertEquals(1, o.getInt("out")); // not the one from tetr.io
                    java.util.Map<String, org.json.JSONObject> from = new java.util.HashMap<>();
                    for (int i = 0; i < o.getJSONArray("hosts").length(); i++) from.put(o.getJSONArray("hosts").getJSONObject(i).getString("host"), o.getJSONArray("hosts").getJSONObject(i));
                    assertEquals(1, from.get("ads.example.com").getInt("n"));
                    assertEquals(1, from.get("ads.example.com").getDouble("often"), .01);
                    assertEquals(0, from.get("ads.example.com").getDouble("before"), 1600);
                    assertTrue(from.containsKey("tetr.io"));
                    assertTrue(o.getLong("round") < 20);
                }
                found++;
            }
            assertEquals(1, found);
            if (who.equals("page")) in.runOnMainSync(app.stalls::clear);
        }
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "문제 해결")));
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "멈춤 기록")));
        shot("stalls");
        int kept = app.stalls.all().size();
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "지우기")));
        answer(false);
        assertEquals(kept, app.stalls.all().size());
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "지우기")));
        answer(true);
        assertEquals(0, app.stalls.all().size());
    }

    /** Where the fingers land is written down with the button that got it, and shown and handed out as a file. */
    @Test
    public void touches() throws Exception {
        in.runOnMainSync(app.touches::clear);
        openPlay(false);
        float dp = app.getResources().getDisplayMetrics().density;
        float[] z = middle("ccw"), l = middle("left"), r = middle("right");
        PadView.Button b = app.pad.button("ccw");
        tap(z[0], z[1], "KeyZ");
        tap(z[0] - (b.size / 2 + 5) * dp, z[1], "KeyZ"); // beside it
        touch(MotionEvent.ACTION_DOWN, l);
        touch(MotionEvent.ACTION_MOVE, r);
        touch(MotionEvent.ACTION_UP, r);
        touch(MotionEvent.ACTION_DOWN, app.pad.getWidth() / 2f, app.pad.getHeight() * .4f); // none of them
        touch(MotionEvent.ACTION_UP, app.pad.getWidth() / 2f, app.pad.getHeight() * .4f);
        AtomicReference<String> text = new AtomicReference<>();
        AtomicReference<Touches.Seen> seen = new AtomicReference<>();
        in.runOnMainSync(() -> {
            text.set(app.touches.text());
            seen.set(app.touches.seen(app.pad));
        });
        android.util.Log.i("TTRTEST", "touches\n" + text.get());
        String kinds = text.get().replaceAll("(?m)^(\\w).*\\n", "$1");
        assertEquals("NRLdududsud", kinds.replaceAll("u$", ""));
        assertTrue(text.get(), text.get().contains(" ccw = ") && text.get().contains(" - = "));
        assertEquals(3, seen.get().n);
        assertEquals(1, seen.get().beside);
        assertEquals(1, seen.get().missed);
        assertEquals(2, seen.get().sums.get("ccw").n);
        assertEquals(-(b.size / 2 + 5) / 2, seen.get().sums.get("ccw").x, 1);
        // The site gets the part of a given time
        long now = System.currentTimeMillis();
        SiteBridge b2 = new SiteBridge(app);
        assertEquals("TTRTOUCH 1\n" + text.get(), b2.touches(now - 60_000, now));
        assertEquals("TTRTOUCH 1\n", b2.touches(now - 120_000, now - 60_000));
        assertEquals("TTRTOUCH 1\n", b2.touches(now + 1000, now + 60_000));
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "문제 해결")));
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "터치 기록")));
        shot("touches");
        // It is still there after the game was left, and with other places the old touches do not count
        in.runOnMainSync(app::leave);
        in.runOnMainSync(() -> {
            assertEquals(3, app.touches.seen(app.pad).n);
            app.pad.button("ccw").x += .02f;
            assertEquals(0, app.touches.seen(app.pad).n);
            app.touches.clear();
            assertEquals("", app.touches.text());
        });
    }

    /** What the page was busy with during a standstill is found out, a loop as well as a full memory being tidied. */
    @Test
    public void probe() throws Exception {
        app.prefs.edit().putBoolean("probe", true).commit();
        openPlay(false);
        SystemClock.sleep(3000);
        in.runOnMainSync(app.stalls::clear);
        String[] work = {"var t=Date.now();while(Date.now()-t<1500);1", "var t=Date.now();window.k=[];while(Date.now()-t<2500){for(var i=0;i<20000;i++)k.push({a:i,b:[i]});if(k.length>4e6)k=[]};1"};
        for (int n = 0; n < work.length; n++) {
            String code = work[n];
            float[] z = middle("ccw");
            org.json.JSONArray why = null;
            for (int round = 0; round < 3 && why == null; round++) { // a small standstill of the emulator's own may be looked at instead
                in.runOnMainSync(app.stalls::clear);
                tap(z[0], z[1], "KeyZ");
                in.runOnMainSync(() -> app.game.evaluateJavascript(code, null));
                for (int i = 0; i < 40 && why == null; i++) {
                    SystemClock.sleep(500);
                    for (org.json.JSONObject o : app.stalls.all()) if (o.has("why") && o.getLong("ms") >= 1000) {
                        why = o.getJSONArray("why");
                        android.util.Log.i("TTRTEST", "why " + n + ": " + Stalls.line(o, false));
                    }
                }
            }
            assertNotNull(app.stalls.all().toString(), why);
            String all = Probe.all(why);
            assertTrue(all, all.contains("CrRendererMain"));
            if (n == 0) assertEquals(all, "테트리오의 계산", Probe.guess(why, 1500));
            else assertTrue(all, all.contains("GC"));
            SystemClock.sleep(Probe.REST + 2000);
            in.runOnMainSync(() -> assertTrue("not started again", android.webkit.TracingController.getInstance().isTracing()));
        }
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "문제 해결")));
        shot("repairs");
        in.runOnMainSync(app::leave);
        boolean[] still = {true};
        for (int i = 0; i < 20 && still[0]; i++) { // it takes a moment
            SystemClock.sleep(500);
            in.runOnMainSync(() -> still[0] = android.webkit.TracingController.getInstance().isTracing());
        }
        assertFalse("goes on after the game", still[0]);
    }

    /** Buttons that show only when pressed. */
    @Test
    public void peek() throws Exception {
        app.prefs.edit().putBoolean("peek", true).commit();
        openPlay(false);
        SystemClock.sleep(3000);
        PadView.Button z = app.pad.button("ccw"), left = app.pad.button("left");
        assertEquals(0, app.pad.seen(z), 0);
        assertEquals(1, app.pad.seen(app.pad.button("retry")), 0);
        shot("peek_none");
        float[] at = middle("ccw");
        touch(MotionEvent.ACTION_DOWN, at);
        assertEquals(1, app.pad.seen(z), 0);
        assertEquals(0, app.pad.seen(left), 0);
        shot("peek_one");
        touch(MotionEvent.ACTION_UP, at);
        assertEquals("+KeyZ -KeyZ", log());
        assertTrue(app.pad.seen(z) > 0);
        SystemClock.sleep(700);
        assertEquals(0, app.pad.seen(z), 0);
        // A finger where no button is brings them all back for a while
        touch(MotionEvent.ACTION_DOWN, app.pad.getWidth() / 2f, app.pad.getHeight() * .4f);
        touch(MotionEvent.ACTION_UP, app.pad.getWidth() / 2f, app.pad.getHeight() * .4f);
        assertEquals(1, app.pad.seen(left), 0);
        SystemClock.sleep(3000);
        assertEquals(0, app.pad.seen(left), 0);
    }

    /** TETR.IO's visitor counter gets an empty answer from the app and hears nothing. */
    @Test
    public void counter() throws Exception {
        assertTrue(app.quiet());
        openPlay(false);
        in.runOnMainSync(() -> app.game.evaluateJavascript("window.got=[];"
            + "fetch('https://moon.kagari.moe/matomo.php?a=1',{method:'POST',body:'x',credentials:'include'}).then(r=>got.push('fetch '+r.status),e=>got.push('fetch '+e));"
            + "var x=new XMLHttpRequest();x.open('GET','https://moon.kagari.moe/matomo.php');x.onloadend=()=>got.push('xhr '+x.status);x.send();"
            + "var s=document.createElement('script');s.src='https://moon.kagari.moe/matomo.js';s.onload=()=>got.push('script');s.onerror=()=>got.push('script error');document.head.append(s)", null));
        SystemClock.sleep(3000);
        assertEquals("\"fetch 204,script,xhr 204\"", js(app.game, "got.sort().join()"));
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "문제 해결")));
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "테트리오 방문 통계")));
        assertFalse(app.quiet());
    }

    /** Advertisements come as always until the player has them kept out in the menu; then their servers hear nothing, and others still do. */
    @Test
    public void adverts() throws Exception {
        assertTrue(app.plain());
        openPlay(false);
        in.runOnMainSync(app::back);
        shot("menu_ads");
        // Switching it loads the game anew, both ways
        for (boolean on : new boolean[]{false, true}) {
            js(app.game, "window.mark=1");
            in.runOnMainSync(() -> assertTrue(tapText(app.play, "광고 막기")));
            answer(true);
            until(app.game, "window.log&&!window.mark", 20);
            assertEquals(on, app.plain());
            assertEquals(on, app.plainNow());
            if (!on) in.runOnMainSync(app::back);
        }
        in.runOnMainSync(() -> app.game.evaluateJavascript("window.got=[];"
            + "for(const [n,h] of [['a','a.pub.network'],['b','securepubads.g.doubleclick.net'],['c','notpub.network.invalid']]){"
            + "const s=document.createElement('script');s.src='https://'+h+'/x.js';s.onload=()=>got.push(n);s.onerror=()=>got.push(n+' none');document.head.append(s)}", null));
        SystemClock.sleep(4000);
        assertEquals("\"a,b,c none\"", js(app.game, "got.sort().join()"));
        assertTrue(app.asked(true).toString(), app.asked(true).contains("a.pub.network 1") && app.asked(true).contains("securepubads.g.doubleclick.net 1"));
        assertTrue(app.asked(false).toString(), app.asked(false).contains("notpub.network.invalid 1"));
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "문제 해결")));
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "광고 기록")));
        shot("ads");
        in.runOnMainSync(() -> assertTrue(tapText(app.play, "복사")));
        CharSequence[] copied = new CharSequence[1];
        in.runOnMainSync(() -> copied[0] = ((android.content.ClipboardManager) app.getSystemService(android.content.Context.CLIPBOARD_SERVICE)).getPrimaryClip().getItemAt(0).getText());
        assertTrue(String.valueOf(copied[0]), copied[0].toString().contains("광고 막기 켜짐") && copied[0].toString().contains("a.pub.network 1"));
    }

    /** TETR.IO's own START lies under Space, which nobody sees there: outside play a touch there is the key and a tap on the page. */
    @Test
    public void start_under_space() throws Exception {
        openPlay(false);
        float dp = app.getResources().getDisplayMetrics().density;
        float[] space = middle("hard"), z = middle("ccw");
        PadView.Button b = app.pad.button("ccw");
        float[] beside = {z[0], z[1] + (b.size / 2 + 30) * dp};
        js(app.game, "at=[];addEventListener('click',e=>at.push(Math.round(e.clientX),Math.round(e.clientY)));0");
        js(app.game, "taps=0");
        tap(space[0], space[1], "Space");
        tap(space[0] + 60 * dp, space[1], "Space"); // again right after, as someone does whose first tap did nothing
        SystemClock.sleep(600);
        assertEquals("2", js(app.game, "taps"));
        String at = js(app.game, "at.join(' ')").replace("\"", "");
        float k = Integer.parseInt(js(app.game, "innerWidth")) / (float) app.game.getWidth();
        assertEquals(at, 4, at.split(" ").length);
        assertEquals(space[0] * k, Float.parseFloat(at.split(" ")[0]), 3);
        assertEquals(space[1] * k, Float.parseFloat(at.split(" ")[1]), 3);
        // A button that is seen there is only itself; with a press before it, the zone around it is wide and taps too
        tap(z[0], z[1], "KeyZ");
        SystemClock.sleep(400);
        assertEquals("2", js(app.game, "taps"));
        tap(beside[0], beside[1], "KeyZ");
        SystemClock.sleep(400);
        assertEquals("3", js(app.game, "taps"));
        // A finger that stays down holds the key and is no tap
        SystemClock.sleep(2600);
        js(app.game, "taps=0");
        touch(MotionEvent.ACTION_DOWN, space);
        SystemClock.sleep(600);
        touch(MotionEvent.ACTION_UP, space);
        assertEquals("+Space -Space", log());
        assertEquals("0", js(app.game, "taps"));
        // While pieces fall, every touch is a key and nothing else
        for (int i = 0; i < 8; i++) {
            touch(MotionEvent.ACTION_DOWN, z);
            touch(MotionEvent.ACTION_UP, z);
        }
        js(app.game, "taps=0;log.length=0");
        tap(space[0], space[1], "Space");
        tap(beside[0], beside[1], "KeyZ");
        SystemClock.sleep(400);
        assertEquals("0", js(app.game, "taps"));
    }

    /** Pressing Space shows nothing, for the board lies under it; where buttons show only when pressed it is never there. */
    @Test
    public void space() throws Exception {
        openPlay(false);
        SystemClock.sleep(3000);
        for (String id : new String[]{"hard", "ccw"}) {
            int rest = cover(id);
            float[] at = middle(id);
            touch(MotionEvent.ACTION_DOWN, at);
            int down = cover(id);
            shot("space_" + id);
            touch(MotionEvent.ACTION_UP, at);
            android.util.Log.i("TTRTEST", "cover " + id + ": " + rest + " pressed " + down + " of 255");
            if (id.equals("hard")) assertTrue(rest < 80 && down == rest);
            else assertTrue(down > 200);
        }
        log();
        app.pad.peek = true;
        SystemClock.sleep(3000);
        assertEquals(0, cover("hard"));
        float[] at = middle("hard");
        touch(MotionEvent.ACTION_DOWN, at);
        assertEquals(0, cover("hard"));
        touch(MotionEvent.ACTION_UP, at);
        assertEquals(0, cover("hard"));
        assertEquals("+Space -Space", log());
        in.runOnMainSync(app.pad::reveal); // a tap beside the buttons still shows where it is
        assertTrue(cover("hard") > 0);
    }

    /** How much a button hides, 0 to 255, beside its picture. */
    private int cover(String id) {
        android.graphics.Bitmap p = android.graphics.Bitmap.createBitmap(app.pad.getWidth(), app.pad.getHeight(), android.graphics.Bitmap.Config.ARGB_8888);
        in.runOnMainSync(() -> app.pad.draw(new android.graphics.Canvas(p)));
        PadView.Button b = app.pad.button(id);
        float dp = app.getResources().getDisplayMetrics().density;
        return android.graphics.Color.alpha(p.getPixel(Math.round(b.x * p.getWidth() - b.half() * dp * .8f), Math.round(b.y * p.getHeight())));
    }

    private boolean tapSelf(android.view.View v, String text) {
        if (v instanceof android.widget.TextView && text.contentEquals(((android.widget.TextView) v).getText())) return v.performClick();
        if (v instanceof android.view.ViewGroup)
            for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) if (tapSelf(((android.view.ViewGroup) v).getChildAt(i), text)) return true;
        return false;
    }

    @Test
    public void sizes() throws Exception {
        openPlay(false);
        int full = Math.round(app.pad.getWidth() / app.getResources().getDisplayMetrics().density);
        StringBuilder seen = new StringBuilder("css width of " + full + ":");
        for (int z : new int[]{100, 60, 40}) {
            app.prefs.edit().putInt("zoom", z).commit();
            in.runOnMainSync(app::zoom);
            SystemClock.sleep(1200);
            seen.append(' ').append(z).append("%=").append(js(app.game, "innerWidth+'/'+visualViewport.scale+'/'+devicePixelRatio"));
        }
        Log.i("TTRTEST", seen.toString());
        shot("play_40");
        app.prefs.edit().putInt("zoom", 60).commit();
        in.runOnMainSync(app::zoom);
        SystemClock.sleep(1200);
        double got = Double.parseDouble(js(app.game, "innerWidth"));
        assertEquals("the game should get more room when shown smaller. " + seen, full / .6, got, 12);
    }

    @Test
    public void menuAndUpright() throws Exception {
        openPlay(true);
        shot("play_tall");
        apart();
        in.runOnMainSync(() -> app.pad.setKeyboard(false));
        apart();
        shot("play_tall_thumbs");
        in.runOnMainSync(() -> app.pad.setKeyboard(true));
        in.runOnMainSync(app::back);
        shot("menu");
        in.runOnMainSync(app::back);
        // The two that change how the game looks are set with the game in sight
        in.runOnMainSync(app::back);
        in.runOnMainSync(() -> tapText(app.play, "진하기·게임 크기"));
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "+")));
        assertEquals(.65f, app.pad.opacity, .001);
        shot("looks");
        in.runOnMainSync(() -> assertTrue(tapSelf(app.play, "완료")));
        assertFalse(app.menu.close());
        float[] l = middle("left");
        touch(MotionEvent.ACTION_DOWN, l);
        touch(MotionEvent.ACTION_UP, l);
        assertEquals("+ArrowLeft -ArrowLeft", log());
        // Hidden, the game takes the whole screen
        in.runOnMainSync(() -> app.showPad(false));
        SystemClock.sleep(700);
        assertEquals(app.play.getHeight(), app.game.getHeight());
        shot("hidden");
        in.runOnMainSync(() -> app.showPad(true));
        SystemClock.sleep(700);
        assertTrue(app.game.getHeight() < app.play.getHeight() * .6);
        // Dragging a button while arranging moves it and presses nothing
        in.runOnMainSync(app::back);
        SystemClock.sleep(500);
        in.runOnMainSync(() -> tapText(app.play, "직접 옮기기"));
        SystemClock.sleep(500);
        touch(MotionEvent.ACTION_DOWN, l);
        touch(MotionEvent.ACTION_MOVE, l[0] + 60, l[1] + 90);
        touch(MotionEvent.ACTION_UP, l[0] + 60, l[1] + 90);
        shot("arrange");
        in.runOnMainSync(app::back);
        assertEquals("", log());
        assertEquals(l[1] + 90, middle("left")[1], 3);
        assertTrue(app.prefs.getString("keys_tall", "").contains("left"));
        in.runOnMainSync(app::leave);
        assertFalse(app.playing());
    }

    /** Yes or no to the question on the screen. */
    private void answer(boolean yes) {
        SystemClock.sleep(500);
        in.runOnMainSync(() -> {
            assertTrue("nothing was asked", app.menu.dialog.isShowing());
            app.menu.dialog.getButton(yes ? android.app.AlertDialog.BUTTON_POSITIVE : android.app.AlertDialog.BUTTON_NEGATIVE).performClick();
        });
        SystemClock.sleep(500);
    }

    private boolean tapText(android.view.View v, String text) {
        if (v instanceof android.widget.TextView && text.contentEquals(((android.widget.TextView) v).getText())) return ((android.view.View) v.getParent()).performClick();
        if (v instanceof android.view.ViewGroup)
            for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) if (tapText(((android.view.ViewGroup) v).getChildAt(i), text)) return true;
        return false;
    }

    @Test
    public void site() throws Exception {
        until(app.site, "document.querySelector('.play-card')", 60);
        SystemClock.sleep(3000);
        shot("site_home");
        // Any player, asked for by the app
        js(app.site, "fetch('live/api/users/turtle').then(r=>r.json()).then(j=>window.got=j);0");
        until(app.site, "window.got", 30);
        assertEquals("\"turtle\"", js(app.site, "got.success&&got.data.username"));
        js(app.site, "fetch('live/api/../../../etc').then(r=>r.text()).catch(()=>0);location.hash='#/lb/league';0");
        until(app.site, "document.querySelector('.board .row .place')", 40);
        painted("ranking");
        shot("site_ranking");
        // A file made in the page
        String name = "ttr-test-" + System.currentTimeMillis() + ".csv";
        assertEquals("true", js(app.site, "TTRApp.saveStart('" + name + "','text/csv')&&TTRApp.savePart(btoa('a,b'))&&TTRApp.savePart(btoa('c'))&&TTRApp.saveEnd(true)"));
        try (Cursor c = app.getContentResolver().query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, new String[]{MediaStore.Downloads.SIZE}, MediaStore.Downloads.DISPLAY_NAME + "=?", new String[]{name}, null)) {
            assertNotNull(c);
            assertTrue(c.moveToFirst());
            assertEquals(4, c.getInt(0));
        }
        // The game's address opens the game, not a browser
        js(app.site, "location.href='https://tetr.io/#R:abc';0");
        SystemClock.sleep(2500);
        assertTrue(app.playing());
        // A replay has the screen to itself, and one step back leaves it for good
        assertTrue(app.watching);
        assertEquals(android.view.View.GONE, app.pad.getVisibility());
        shot("replay");
        in.runOnMainSync(app::back);
        assertFalse(app.playing());
        in.runOnMainSync(() -> app.play(null));
        assertFalse(app.watching);
        assertEquals(android.view.View.VISIBLE, app.pad.getVisibility());
        in.runOnMainSync(app::leave);
        // Also after playing, where the front page of the same address is open
        WebView played = app.game;
        in.runOnMainSync(() -> app.play("https://tetr.io/#R:abc"));
        assertTrue(app.watching && app.game != played);
        in.runOnMainSync(app::leave);
        // A match in the viewer, from its list
        js(app.site, "location.href='watch.html';0");
        until(app.site, "document.querySelector('#sampleList .preset-item')", 60);
        js(app.site, "document.querySelector('#sampleList .preset-item').click();0");
        until(app.site, "/VS/i.test(document.querySelector('#matchTitle')?.textContent||'')", 60);
        painted("viewer");
        SystemClock.sleep(3000);
        shot("viewer");
    }

    private void url(String part) throws Exception {
        until(app.site, "location.href.endsWith('" + part + "')&&document.readyState=='complete'", 40);
    }

    /** Back closes a sheet of the page first, then steps back, and at the bottom only puts the app aside. */
    @Test
    public void back() throws Exception {
        until(app.site, "document.querySelector('.play-card')", 60);
        js(app.site, "location.hash='#/search';0");
        url("#/search");
        js(app.site, "window.sheet=true;window.ttrBack=()=>{const s=sheet;sheet=false;return s};0");
        in.runOnMainSync(app::back);
        SystemClock.sleep(1000);
        assertEquals("false", js(app.site, "sheet"));
        url("#/search");
        in.runOnMainSync(app::back);
        SystemClock.sleep(1000);
        assertEquals("false", js(app.site, "location.hash=='#/search'"));
        // A page that hangs is left all the same
        js(app.site, "location.hash='#/search';0");
        url("#/search");
        in.runOnMainSync(() -> {
            app.site.evaluateJavascript("var t=Date.now();while(Date.now()-t<3000);", null);
            app.back();
        });
        SystemClock.sleep(5000);
        assertEquals("false", js(app.site, "location.hash=='#/search'"));
        MainActivity was = app;
        in.runOnMainSync(app::back);
        SystemClock.sleep(1500);
        assertFalse("the app ended", was.isFinishing() || was.isDestroyed());
        Log.i("TTRTEST", "put aside: " + !was.hasWindowFocus()); // up to what else there is to show
        // the same page is still there
        js(app.site, "window.mark=1;0");
        in.getTargetContext().startActivity(new Intent(in.getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        SystemClock.sleep(2000);
        assertTrue(was == MainActivity.now);
        assertEquals("1", js(app.site, "window.mark"));
    }

    /** Ended by Android in the background, the app comes back to its page and to the game. */
    @Test
    public void restored() throws Exception {
        until(app.site, "document.querySelector('.play-card')", 60);
        js(app.site, "location.hash='#/search';0");
        url("#/search");
        openPlay(false);
        in.runOnMainSync(app::recreate);
        SystemClock.sleep(3000);
        app = MainActivity.now;
        assertTrue(app.playing());
        until(app.game, "window.log", 20);
        in.runOnMainSync(app::leave);
        url("#/search");
        // Nothing lies below it, so back goes home, and home is the bottom
        in.runOnMainSync(app::back);
        until(app.site, "!/search/.test(location.hash)", 20);
        SystemClock.sleep(1000);
        AtomicReference<Boolean> more = new AtomicReference<>();
        in.runOnMainSync(() -> more.set(app.site.canGoBack()));
        assertFalse(more.get());
    }

    private Intent send(String text) {
        return new Intent(Intent.ACTION_SEND).setClass(in.getTargetContext(), MainActivity.class).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /** A link shared from a chat opens here, also out of the game and over another match; other text changes nothing. */
    @Test
    public void shared() throws Exception {
        until(app.site, "document.querySelector('.play-card')", 60);
        openPlay(false);
        String[][] all = {{"이거 봐 https://tetr.io/#R:abcdef012345 ㅋㅋ", "#/match/abcdef012345"}, {"https://tetr.io/#R:abcdef543210", "#/match/abcdef543210"}, {"https://ch.tetr.io/u/some_one", "#/u/some_one"}, {"hello", "#/u/some_one"}};
        for (String[] s : all) {
            js(app.site, "window.old=1;0");
            in.getTargetContext().startActivity(send(s[0]));
            SystemClock.sleep(1500);
            assertFalse(app.playing());
            url(s[1]);
            // The address alone says little: each match has to be a page loaded anew
            if (s[1].contains("match")) until(app.site, "!window.old", 20);
        }
        // Sent while Android brings an ended app back: the match, not the game that was open
        openPlay(false);
        ActivityLifecycleCallback early = (a, stage) -> {
            if (stage == Stage.CREATED) in.callActivityOnNewIntent(a, send("https://tetr.io/#R:abcdef678901"));
        };
        in.runOnMainSync(() -> {
            ActivityLifecycleMonitorRegistry.getInstance().addLifecycleCallback(early);
            app.recreate();
        });
        SystemClock.sleep(3000);
        in.runOnMainSync(() -> ActivityLifecycleMonitorRegistry.getInstance().removeLifecycleCallback(early));
        app = MainActivity.now;
        assertFalse(app.playing());
        url("#/match/abcdef678901");
    }

    /** A dead page of the one does not start anything behind the other. */
    @Test
    public void crash() throws Exception {
        until(app.site, "document.querySelector('.play-card')", 60);
        openPlay(false);
        WebView site = app.site, game = app.game;
        in.runOnMainSync(() -> app.game.loadUrl("chrome://crash")); // both pages may live in the process that ends
        SystemClock.sleep(5000);
        assertTrue(app.playing());
        assertTrue(app.game != null && app.game != game);
        until(app.game, "window.log", 20);
        if (app.site != site) assertEquals(android.view.View.GONE, app.site.getVisibility());
        in.runOnMainSync(app::leave);
        in.runOnMainSync(() -> app.site.loadUrl("chrome://crash"));
        SystemClock.sleep(5000);
        until(app.site, "document.querySelector('.play-card')", 60);
        // The game, if it went with it, waits until it is wanted
        in.runOnMainSync(() -> app.play(null));
        SystemClock.sleep(1500);
        until(app.game, "window.log", 20);
    }

    private String shell(String command) throws Exception {
        try (java.io.InputStream i = new android.os.ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(command))) {
            return new String(i.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    /** Without a connection the page says so, and its button opens the very match that was asked for. */
    @Test
    public void offline() throws Exception {
        until(app.site, "document.querySelector('.play-card')", 60);
        try {
            shell("cmd connectivity airplane-mode enable");
            SystemClock.sleep(3000);
            js(app.site, "location.href='watch.html?play=0&t=" + System.currentTimeMillis() + "#R:abcdef012345';0"); // not in the cache
            until(app.site, "/연결하지 못했어요/.test(document.body?.textContent)", 60); // the app's own page; the site has a 다시 시도 too
            shot("offline");
        } finally {
            shell("cmd connectivity airplane-mode disable");
        }
        // The connection takes a while to come back, and the page that says so may come once more
        for (int i = 0; i < 30 && !"true".equals(js(app.site, "location.href.endsWith('#R:abcdef012345')&&!!document.querySelector('#matchTitle')")); i++) {
            js(app.site, "if(/연결하지 못했어요/.test(document.body?.textContent))document.querySelector('a').click();0");
            SystemClock.sleep(2000);
        }
        url("#R:abcdef012345");
        until(app.site, "document.querySelector('#matchTitle')", 60);
    }

    /** The update button up to Android's own question, with this very app as the file. It is made to ask, for doing it would end the test. */
    @Test
    public void update() throws Exception {
        java.io.File f = new java.io.File(app.getCacheDir(), "t.apk");
        app.updater.download(MainActivity.SITE + "watch.html", f);
        assertTrue(f.length() > 100000);
        in.getUiAutomation().executeShellCommand("appops set " + app.getPackageName() + " REQUEST_INSTALL_PACKAGES allow").close();
        SystemClock.sleep(1500);
        assertTrue(app.getPackageManager().canRequestPackageInstalls());
        js(app.site, "window.said=[];window.onTTRUpdate=(s,more)=>said.push(more||s);0");
        java.nio.file.Files.copy(java.nio.file.Paths.get(app.getPackageCodePath()), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        app.updater.install(f, true);
        String who = "";
        for (int i = 0; i < 40 && !who.contains("packageinstaller"); i++) {
            SystemClock.sleep(500);
            android.view.accessibility.AccessibilityNodeInfo n = in.getUiAutomation().getRootInActiveWindow();
            if (n != null) who = String.valueOf(n.getPackageName());
        }
        shot("update");
        assertTrue(who, who.contains("packageinstaller"));
        in.getUiAutomation().performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK);
        SystemClock.sleep(2000);
        assertEquals("\"installing,ask,cancel\"", js(app.site, "said.join()"));
    }

    /** Waits until the page has drawn itself a few times, and notes how long that took and whether it fits its view. */
    private void painted(String what) throws Exception {
        long t = SystemClock.uptimeMillis();
        js(app.site, "window.frames_=0;(function f(){frames_++<20&&requestAnimationFrame(f)})();0");
        until(app.site, "frames_>=20", 40);
        Log.i("TTRTEST", what + ": 20 frames in " + (SystemClock.uptimeMillis() - t) + " ms, page " + js(app.site, "innerWidth+'x'+innerHeight+' '+location.hash")
            + ", view " + app.site.getWidth() / app.getResources().getDisplayMetrics().density + "x" + app.site.getHeight() / app.getResources().getDisplayMetrics().density);
    }

    /** Only when asked for by hand (-e real 1): does TETR.IO itself open here? Looks at it once and touches nothing. */
    @Test
    public void real() throws Exception {
        assumeTrue("1".equals(InstrumentationRegistry.getArguments().getString("real")));
        MainActivity.testPage = null;
        in.runOnMainSync(() -> app.play(null)); // as it is after installing: without advertisements
        SystemClock.sleep(30000);
        shot("real_plain");
        // Does it go on in the small window, out of focus?
        js(app.game, "window.n=0;(function f(){n++;requestAnimationFrame(f)})();0");
        in.runOnMainSync(app::aside);
        SystemClock.sleep(4000);
        shot("real_aside");
        int n = Integer.parseInt(js(app.game, "n"));
        SystemClock.sleep(5000);
        Log.i("TTRTEST", "aside: " + (Integer.parseInt(js(app.game, "n")) - n) / 5 + " pictures a second, " + js(app.game, "document.visibilityState+' '+innerWidth+'x'+innerHeight"));
        in.runOnMainSync(() -> app.play(null));
        SystemClock.sleep(3000);
        Log.i("TTRTEST", "real: " + js(app.game, "document.title+' '+location.href+' '+innerWidth+'x'+innerHeight"));
        Log.i("TTRTEST", "kept out: " + app.asked(true));
        Log.i("TTRTEST", "let through: " + app.asked(false));
        app.prefs.edit().putBoolean("tall", true).commit();
        in.runOnMainSync(app::applyWindow);
        SystemClock.sleep(5000);
        shot("real_tall");
        app.prefs.edit().putBoolean("tall", false).putBoolean("noads", false).commit();
        in.runOnMainSync(() -> {
            app.applyWindow();
            app.reload();
        });
        SystemClock.sleep(30000);
        shot("real_wide");
        Log.i("TTRTEST", "with ads: " + app.asked(false));
    }
}
