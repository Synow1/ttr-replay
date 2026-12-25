package io.github.synow1.ttrmobile;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Display;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Writes down when the game stood still while it was being played, and whose fault it was: this app's own thread, or
 * TETR.IO's page, which is asked now and then for its next picture. Nothing is put into the page for it.
 * What the page fetched from elsewhere (advertisements, mostly) just before is written down too, whether it was let through or not.
 */
final class Stalls {
    private static final int STEP = 250, LONG = 400, PLAYING = 4000, KEEP = 100, BEFORE = 3000;
    private static final String OWN = "tetr.io";
    private final MainActivity app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;
    private boolean on;
    private long due, asked, ownAt; // ownAt: when this app itself was last late
    private int question;
    private long since; // when this stretch of play began
    private final ArrayDeque<Object[]> fetched = new ArrayDeque<>(); // {when, host}, newest last
    final Probe probe;
    private long trimmed; // when Android last asked for memory back
    private final Map<String, Integer> often = new HashMap<>(); // host -> how many since then

    Stalls(MainActivity app) {
        this.app = app;
        probe = new Probe(app);
    }

    /** A file of their own, for the app's settings are backed up and these tell only about this phone. */
    private SharedPreferences kept() {
        SharedPreferences p = app.getSharedPreferences("stalls", Context.MODE_PRIVATE);
        String old = app.prefs.getString("stalls", null); // where they were before 1.14
        if (old != null) {
            p.edit().putString("stalls", old).apply();
            app.prefs.edit().remove("stalls").apply();
        }
        return p;
    }

    void start() {
        if (on) return;
        on = true;
        asked = 0;
        question++; // an answer from before the pause is none of this stretch's
        since = SystemClock.uptimeMillis();
        synchronized (fetched) {
            often.clear();
        }
        due = since + STEP;
        main.postAtTime(tick, due);
        probe.start();
    }

    void stop() {
        on = false;
        main.removeCallbacks(tick);
        probe.stop();
    }

    /** Android wants memory back, upon which a page may tidy up all at once. */
    void trimmed() {
        trimmed = SystemClock.uptimeMillis();
    }

    /** The page fetches something. Comes from a thread of the WebView's own. */
    void fetching(String host) {
        if (host == null) return;
        if (host.equals("tetr.io") || host.endsWith(".tetr.io")) host = OWN;
        synchronized (fetched) {
            fetched.add(new Object[]{SystemClock.uptimeMillis(), host});
            if (fetched.size() > 200) fetched.remove();
            often.merge(host, 1, Integer::sum);
        }
    }

    /**
     * What the page fetched from shortly before the standstill until its end: from whom, how many, how long before it
     * the last came (below 0: during it), and how many a minute they are otherwise, for what comes all the time proves nothing.
     */
    private void around(JSONObject o, long began) throws JSONException {
        Map<String, long[]> hosts = new LinkedHashMap<>();
        JSONArray l = new JSONArray();
        int out = 0;
        double minutes = Math.max(1, (SystemClock.uptimeMillis() - since) / 60000.0);
        synchronized (fetched) {
            for (Object[] f : fetched) {
                if ((long) f[0] < began - BEFORE) continue;
                long[] h = hosts.computeIfAbsent((String) f[1], k -> new long[2]);
                h[0]++;
                h[1] = began - (long) f[0];
                if (!f[1].equals(OWN)) out++;
            }
            for (String h : hosts.keySet()) {
                Integer n = often.get(h);
                l.put(new JSONObject().put("host", h).put("n", hosts.get(h)[0]).put("before", hosts.get(h)[1]).put("often", Math.round((n == null ? 0 : n) / minutes * 10) / 10.0));
            }
        }
        o.put("out", out).put("hosts", l);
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
        if (probe.on()) probe.start();
        due = now + STEP;
        main.postAtTime(tick, due);
    }

    private void add(String who, long ms) {
        if (app.pad == null || SystemClock.uptimeMillis() - ms - app.pad.pressed > PLAYING) return; // nobody was playing
        List<JSONObject> l = all();
        try {
            JSONObject o = new JSONObject().put("at", System.currentTimeMillis()).put("who", who).put("ms", ms).put("quiet", app.quiet()).put("hz", hz()).put("key", (SystemClock.uptimeMillis() - ms - app.pad.pressed) / 1000.0);
            if (Build.VERSION.SDK_INT >= 29) o.put("heat", ((PowerManager) app.getSystemService(Context.POWER_SERVICE)).getCurrentThermalStatus());
            ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
            ((ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(m);
            o.put("free", m.availMem >> 20).put("low", m.lowMemory).put("min", (SystemClock.uptimeMillis() - since) / 60000);
            long began = SystemClock.uptimeMillis() - ms;
            around(o, began);
            if (app.pad.retried > 0) o.put("round", (began - app.pad.retried) / 1000);
            Intent b = app.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED)); // the last one sent, no receiver
            if (b != null) o.put("temp", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0).put("plug", b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
            if (trimmed > 0 && began - trimmed < 10_000) o.put("trim", (began - trimmed) / 1000.0);
            if (probe.writing()) o.put("probe", true); // this one may be its doing
            else if (ms >= 600) {
                long at = o.getLong("at");
                probe.look(began, ms, why -> explain(at, why));
            }
            l.add(o);
        } catch (JSONException e) {
            return;
        }
        keep(l);
    }

    private void explain(long at, JSONArray who) {
        List<JSONObject> l = all();
        try {
            for (JSONObject o : l) if (o.optLong("at") == at) o.put("why", who);
        } catch (JSONException e) {
            return;
        }
        keep(l);
    }

    private void keep(List<JSONObject> l) {
        kept().edit().putString("stalls", new JSONArray(l.subList(Math.max(0, l.size() - KEEP), l.size())).toString()).apply();
    }

    List<JSONObject> all() {
        List<JSONObject> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(kept().getString("stalls", "[]"));
            for (int i = 0; i < a.length(); i++) l.add(a.getJSONObject(i));
        } catch (JSONException e) {
            l.clear();
        }
        return l;
    }

    void clear() {
        kept().edit().remove("stalls").apply();
    }

    private int hz() {
        Display d = app.pad.getDisplay();
        return d == null ? 0 : Math.round(d.getRefreshRate());
    }

    /** What they have in common. For reading (`plain`) it says first whose fault most were and leaves out what never was; a copy keeps every number. */
    String summary(boolean plain) {
        int page = 0, own = 0, hot = 0, low = 0, out = 0, plug = 0;
        for (JSONObject o : all()) {
            if (o.optString("who").equals("page")) page++;
            else own++;
            if (o.optInt("heat") >= 2) hot++;
            if (o.optBoolean("low")) low++;
            if (o.optInt("out") > 0) out++;
            if (o.optBoolean("plug")) plug++;
        }
        int hz = hz();
        if (!plain) return "테트리오 " + page + "번 · 앱 " + own + "번\n직전에 광고 같은 바깥 요청 " + out + "번 · 충전 중 " + plug + "번\n폰이 뜨거울 때 " + hot + "번 · 메모리 부족할 때 " + low + "번 · 화면 " + hz + "Hz";
        int all = page + own;
        return (page == own ? "테트리오 " + page + "번, 앱 " + own + "번" : (page > own ? "대부분 테트리오 페이지가" : "대부분 앱 쪽이") + " 멈췄어요 (" + all + "번 중 " + Math.max(page, own) + "번)")
            + "\n직전에 바깥 요청 " + out + "번" + (plug > 0 ? " · 충전 중 " + plug + "번" : "") + (hot > 0 ? " · 폰이 뜨거울 때 " + hot + "번" : "") + (low > 0 ? " · 메모리 부족할 때 " + low + "번" : "")
            + "\n지금 화면 " + hz + "Hz";
    }

    private static final String[] HEAT = {"발열 없음", "조금 따뜻함", "뜨거움", "매우 뜨거움"};

    static String line(JSONObject o, boolean plain) {
        int heat = o.optInt("heat", -1);
        return new SimpleDateFormat("M/d HH:mm:ss", Locale.KOREA).format(new Date(o.optLong("at"))) + "  " + (o.optString("who").equals("page") ? "테트리오" : "앱")
            + String.format(Locale.KOREA, " %.1f초", o.optLong("ms") / 1000.0)
            + (heat < 0 ? "" : " · " + (plain ? HEAT[Math.min(3, heat)] : "발열 " + heat)) + (o.optInt("hz") > 0 ? " · " + o.optInt("hz") + "Hz" : "") + " · 남은 메모리 " + o.optLong("free") + "MB" + (o.optBoolean("low") ? " (부족)" : "")
            + (o.has("min") ? " · " + o.optInt("min") + "분째" : "") + (o.has("temp") ? " · 배터리 " + o.optDouble("temp") + "도" + (o.optBoolean("plug") ? " 충전 중" : "") : "")
            + (!o.has("key") ? "" : o.optDouble("key") < 0 ? " · 멈춘 중에도 침" : String.format(Locale.KOREA, " · 마지막 입력 %.1f초 전", o.optDouble("key")))
            + (o.has("round") ? " · R 누르고 " + o.optInt("round") + "초" : "") + hosts(o, plain)
            + (o.has("trim") ? String.format(Locale.KOREA, " · 메모리 반납 요청 %.1f초 전", o.optDouble("trim")) : "") + (o.optBoolean("probe") ? " · 원인 기록을 저장하던 중" : "")
            + (o.optJSONArray("why") == null ? "" : " · 원인: " + Probe.guess(o.optJSONArray("why"), o.optLong("ms")) + (plain ? "" : " [" + Probe.all(o.optJSONArray("why")) + "]"))
            + (o.optBoolean("quiet") ? " · 통계 막음" : "");
    }

    private static String hosts(JSONObject o, boolean plain) {
        JSONArray l = o.optJSONArray("hosts");
        if (l == null) return o.has("out") ? " · 바깥 요청 " + o.optInt("out") + (o.optInt("out") > 0 ? " (" + o.optString("host") + ")" : "") : ""; // written by 1.9
        if (l.length() == 0) return " · 직전 요청 없음";
        StringBuilder s = new StringBuilder(" · 직전 요청:");
        for (int i = 0; i < l.length(); i++) {
            JSONObject h = l.optJSONObject(i);
            double before = h.optLong("before") / 1000.0, often = h.optDouble("often");
            s.append(i > 0 ? ", " : " ").append(h.optString("host")).append(" ").append(h.optInt("n")).append("개 ")
                .append(before < 0 ? "멈춘 중" : String.format(Locale.KOREA, "%.1f초 전", before))
                .append(!plain ? " 평소 분당 " + often : often < 1 ? " (평소 1분에 1번 미만)" : " (평소 1분에 " + Math.round(often) + "번)");
        }
        return s.toString();
    }
}
