package io.github.synow1.ttrmobile;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Writes down when the game stood still while it was being played, and whose fault it was: this app's own thread, or
 * TETR.IO's page, which is asked now and then for its next picture. Nothing is put into the page for it.
 */
final class Stalls {
    private static final int STEP = 250, LONG = 400, PLAYING = 4000, KEEP = 100;
    private final MainActivity app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;
    private boolean on;
    private long due, asked, ownAt; // ownAt: when this app itself was last late
    private int question;

    Stalls(MainActivity app) {
        this.app = app;
    }

    void start() {
        if (on) return;
        on = true;
        asked = 0;
        due = SystemClock.uptimeMillis() + STEP;
        main.postAtTime(tick, due);
    }

    void stop() {
        on = false;
        main.removeCallbacks(tick);
    }

    /** True if this thread stood still just now; what else came late because of it is not the page's fault. */
    private boolean own() {
        long now = SystemClock.uptimeMillis(), late = now - due;
        if (late > LONG) {
            ownAt = now;
            add("app", late);
            due = now;
        }
        return now - ownAt < STEP || ownAt >= asked && asked > 0;
    }

    private void tick() {
        if (!on) return;
        own();
        long now = SystemClock.uptimeMillis();
        WebView game = app.game;
        if (game != null && (asked == 0 || now - asked > 15000)) {
            int id = ++question;
            asked = now;
            game.postVisualStateCallback(id, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long answered) {
                    if (!on || answered != question) return;
                    long took = SystemClock.uptimeMillis() - asked;
                    if (!own() && took > LONG) add("page", took);
                    asked = 0;
                }
            });
        }
        due = now + STEP;
        main.postAtTime(tick, due);
    }

    private void add(String who, long ms) {
        if (app.pad == null || SystemClock.uptimeMillis() - ms - app.pad.pressed > PLAYING) return; // nobody was playing
        List<JSONObject> l = all();
        try {
            JSONObject o = new JSONObject().put("at", System.currentTimeMillis()).put("who", who).put("ms", ms);
            if (Build.VERSION.SDK_INT >= 29) o.put("heat", ((PowerManager) app.getSystemService(Context.POWER_SERVICE)).getCurrentThermalStatus());
            ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
            ((ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(m);
            l.add(o.put("free", m.availMem >> 20).put("low", m.lowMemory));
        } catch (JSONException e) {
            return;
        }
        app.prefs.edit().putString("stalls", new JSONArray(l.subList(Math.max(0, l.size() - KEEP), l.size())).toString()).apply();
    }

    List<JSONObject> all() {
        List<JSONObject> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(app.prefs.getString("stalls", "[]"));
            for (int i = 0; i < a.length(); i++) l.add(a.getJSONObject(i));
        } catch (JSONException e) {
            l.clear();
        }
        return l;
    }

    void clear() {
        app.prefs.edit().remove("stalls").apply();
    }

    String summary() {
        int page = 0, own = 0, hot = 0, low = 0;
        for (JSONObject o : all()) {
            if (o.optString("who").equals("page")) page++;
            else own++;
            if (o.optInt("heat") >= 2) hot++;
            if (o.optBoolean("low")) low++;
        }
        return "테트리오 " + page + "번 · 앱 " + own + "번\n폰이 뜨거울 때 " + hot + "번 · 메모리 부족할 때 " + low + "번";
    }

    static String line(JSONObject o) {
        int heat = o.optInt("heat", -1);
        return new SimpleDateFormat("M/d HH:mm:ss", Locale.KOREA).format(new Date(o.optLong("at"))) + "  " + (o.optString("who").equals("page") ? "테트리오" : "앱")
            + String.format(Locale.KOREA, " %.1f초", o.optLong("ms") / 1000.0)
            + (heat < 0 ? "" : " · 발열 " + heat) + " · 남은 메모리 " + o.optLong("free") + "MB" + (o.optBoolean("low") ? " (부족)" : "");
    }
}
