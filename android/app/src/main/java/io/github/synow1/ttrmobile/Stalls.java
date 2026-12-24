package io.github.synow1.ttrmobile;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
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
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Writes down when the game stood still while it was being played, and whose fault it was: this app's own thread, or
 * TETR.IO's page, which is asked now and then for its next picture. Nothing is put into the page for it.
 * What the page fetched from elsewhere (advertisements, mostly) just before is written down too; it is only watched, never stopped.
 */
final class Stalls {
    private static final int STEP = 250, LONG = 400, PLAYING = 4000, KEEP = 100, BEFORE = 3000;
    private final MainActivity app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;
    private boolean on;
    private long due, asked, ownAt; // ownAt: when this app itself was last late
    private int question;
    private long since; // when this stretch of play began
    private final ArrayDeque<Object[]> fetched = new ArrayDeque<>(); // {when, host}, newest last

    Stalls(MainActivity app) {
        this.app = app;
    }

    void start() {
        if (on) return;
        on = true;
        asked = 0;
        since = SystemClock.uptimeMillis();
        due = since + STEP;
        main.postAtTime(tick, due);
    }

    void stop() {
        on = false;
        main.removeCallbacks(tick);
    }

    /** The page fetches something. Comes from a thread of the WebView's own. */
    void fetching(String host) {
        if (host == null || host.equals("tetr.io") || host.endsWith(".tetr.io")) return;
        synchronized (fetched) {
            fetched.add(new Object[]{SystemClock.uptimeMillis(), host});
            if (fetched.size() > 200) fetched.remove();
        }
    }

    /** What came from elsewhere since then: how many, and from whom the most. */
    private void elsewhere(JSONObject o, long from) throws JSONException {
        Map<String, Integer> hosts = new LinkedHashMap<>();
        int all = 0;
        synchronized (fetched) {
            for (Object[] f : fetched) {
                if ((long) f[0] < from) continue;
                all++;
                hosts.merge((String) f[1], 1, Integer::sum);
            }
        }
        String most = "";
        for (String h : hosts.keySet()) if (most.isEmpty() || hosts.get(h) > hosts.get(most)) most = h;
        o.put("out", all).put("host", most);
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
            o.put("free", m.availMem >> 20).put("low", m.lowMemory).put("min", (SystemClock.uptimeMillis() - since) / 60000);
            elsewhere(o, SystemClock.uptimeMillis() - ms - BEFORE);
            Intent b = app.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED)); // the last one sent, no receiver
            if (b != null) o.put("temp", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0).put("plug", b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
            l.add(o);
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
        int page = 0, own = 0, hot = 0, low = 0, out = 0, plug = 0;
        for (JSONObject o : all()) {
            if (o.optString("who").equals("page")) page++;
            else own++;
            if (o.optInt("heat") >= 2) hot++;
            if (o.optBoolean("low")) low++;
            if (o.optInt("out") > 0) out++;
            if (o.optBoolean("plug")) plug++;
        }
        return "테트리오 " + page + "번 · 앱 " + own + "번\n직전에 광고 같은 바깥 요청 " + out + "번 · 충전 중 " + plug + "번\n폰이 뜨거울 때 " + hot + "번 · 메모리 부족할 때 " + low + "번";
    }

    static String line(JSONObject o) {
        int heat = o.optInt("heat", -1);
        return new SimpleDateFormat("M/d HH:mm:ss", Locale.KOREA).format(new Date(o.optLong("at"))) + "  " + (o.optString("who").equals("page") ? "테트리오" : "앱")
            + String.format(Locale.KOREA, " %.1f초", o.optLong("ms") / 1000.0)
            + (heat < 0 ? "" : " · 발열 " + heat) + " · 남은 메모리 " + o.optLong("free") + "MB" + (o.optBoolean("low") ? " (부족)" : "")
            + (o.has("min") ? " · " + o.optInt("min") + "분째" : "") + (o.has("temp") ? " · 배터리 " + o.optDouble("temp") + "도" + (o.optBoolean("plug") ? " 충전 중" : "") : "")
            + (o.has("out") ? " · 바깥 요청 " + o.optInt("out") + (o.optInt("out") > 0 ? " (" + o.optString("host") + ")" : "") : "");
    }
}
