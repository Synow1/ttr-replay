package io.github.synow1.ttrmobile;

import android.os.SystemClock;
import android.util.JsonReader;
import android.util.JsonToken;
import android.webkit.TracingConfig;
import android.webkit.TracingController;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Finds out what the page was busy with while it stood still, from WebView's own record of its work (TracingController).
 * That record holds names and times only, WebView leaves out addresses and contents, and it never leaves the phone.
 * It costs some speed, so it runs only when switched on.
 */
final class Probe {
    static final int REST = 10_000; // between two looks: writing the record out is work as well
    private final MainActivity app;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private boolean wanted, writing;
    private long rested;

    Probe(MainActivity app) {
        this.app = app;
    }

    boolean on() {
        return app.prefs.getBoolean("probe", false);
    }

    /** Asked again with every look at the page: right after a stop it cannot start yet. */
    void start() {
        wanted = on();
        TracingController t = TracingController.getInstance();
        if (!wanted || writing || t.isTracing()) return;
        t.start(new TracingConfig.Builder().addCategories("toplevel", "v8", "devtools.timeline", "disabled-by-default-v8.gc", "gpu")
            .setTracingMode(TracingConfig.RECORD_CONTINUOUSLY).build()); // the newest pushes out the oldest
    }

    void stop() {
        wanted = false;
        if (!writing) TracingController.getInstance().stop(null, worker);
    }

    boolean writing() {
        return writing;
    }

    /** Looks at the standstill that has just ended and hands over who was busy with what; nothing if it is not on or was just asked. */
    void look(long began, long ms, java.util.function.Consumer<JSONArray> found) {
        TracingController t = TracingController.getInstance();
        long now = SystemClock.uptimeMillis();
        if (writing || now < rested || !t.isTracing()) return;
        File f = new File(app.getCacheDir(), "probe.json");
        long asleep = SystemClock.elapsedRealtime() - now;
        try {
            writing = t.stop(new FileOutputStream(f) {
                private final AtomicBoolean closed = new AtomicBoolean();

                @Override
                public void close() throws IOException {
                    super.close();
                    // Android closes a stream once more when it clears it away, and by then the file is that of the next look
                    if (closed.getAndSet(true)) return;
                    long size = f.length(), written = SystemClock.uptimeMillis();
                    JSONArray who;
                    try {
                        who = read(f, began * 1000, ms * 1000, now * 1000, asleep * 1000);
                    } catch (IOException | JSONException | RuntimeException e) {
                        who = failed(e);
                    }
                    f.delete();
                    JSONArray result = who;
                    android.util.Log.i("TTRTEST", "record of " + size / 1000 + " kB, written in " + (written - now) + " ms, read in " + (SystemClock.uptimeMillis() - written) + " ms");
                    app.runOnUiThread(() -> {
                        writing = false;
                        rested = SystemClock.uptimeMillis() + REST;
                        found.accept(result);
                        if (wanted) start();
                    });
                }
            }, worker);
        } catch (IOException e) {
            android.util.Log.w("TTR", "no room for the record", e);
        }
    }

    /** Says in the player's own list why there is nothing to see. */
    private static JSONArray failed(Exception e) {
        JSONArray l = new JSONArray();
        try {
            l.put(new JSONObject().put("who", "기록을 읽지 못함 " + e).put("busy", 0).put("cpu", 0));
        } catch (JSONException never) {
            // it is no number
        }
        return l;
    }

    private static final class Task {
        long from, to, cpu, inside; // microseconds; inside: what its parts took
        String name;
    }

    /** All times in microseconds. `asleep`: how far the clock that goes on in the phone's sleep is ahead, for the record may use that one. */
    static JSONArray read(File f, long began, long ms, long now, long asleep) throws IOException, JSONException {
        Map<String, List<Task>> threads = new HashMap<>();
        Map<String, String> names = new HashMap<>();
        long[] newest = {0};
        List<Object[]> all = new ArrayList<>();
        try (JsonReader r = new JsonReader(new InputStreamReader(Files.newInputStream(f.toPath()), StandardCharsets.UTF_8))) {
            r.setLenient(true);
            r.beginObject();
            while (r.hasNext()) {
                if (!r.nextName().equals("traceEvents")) {
                    r.skipValue();
                    continue;
                }
                r.beginArray();
                while (r.hasNext()) event(r, names, all, newest);
                r.endArray();
            }
        }
        if (Math.abs(newest[0] - now - asleep) < Math.abs(newest[0] - now)) began += asleep;
        for (Object[] e : all) {
            Task t = (Task) e[1];
            if (t.to > began && t.from < began + ms) threads.computeIfAbsent((String) e[0], k -> new ArrayList<>()).add(t);
        }
        List<JSONObject> who = new ArrayList<>();
        for (Map.Entry<String, List<Task>> e : threads.entrySet()) {
            JSONObject o = sum(e.getValue(), began, began + ms);
            if (o.getLong("busy") * 5000 >= ms) who.add(o.put("who", names.getOrDefault(e.getKey(), "?")));
        }
        who.sort((a, b) -> Long.compare(b.optLong("busy"), a.optLong("busy")));
        return new JSONArray(who.subList(0, Math.min(4, who.size())));
    }

    /** One entry of the record: the name of a thread, or a task that took a while. */
    private static void event(JsonReader r, Map<String, String> names, List<Object[]> all, long[] newest) throws IOException {
        Task t = new Task();
        String kind = "", pid = "", tid = "", called = null;
        long took = 0;
        r.beginObject();
        while (r.hasNext()) {
            String key = r.nextName();
            if (r.peek() == JsonToken.NULL) r.skipValue();
            else if (key.equals("name")) t.name = r.nextString();
            else if (key.equals("ph")) kind = r.nextString();
            else if (key.equals("pid")) pid = r.nextString();
            else if (key.equals("tid")) tid = r.nextString();
            else if (key.equals("ts")) t.from = (long) r.nextDouble();
            else if (key.equals("dur")) took = (long) r.nextDouble();
            else if (key.equals("tdur")) t.cpu = (long) r.nextDouble();
            else if (key.equals("args") && r.peek() == JsonToken.BEGIN_OBJECT) { // comes before the entry's own name
                r.beginObject();
                while (r.hasNext()) if (r.nextName().equals("name") && r.peek() == JsonToken.STRING) called = r.nextString(); else r.skipValue();
                r.endObject();
            } else r.skipValue();
        }
        r.endObject();
        String thread = pid + "/" + tid;
        if (called != null && "thread_name".equals(t.name)) names.put(thread, called);
        if (kind.equals("M")) return;
        t.to = t.from + took;
        newest[0] = Math.max(newest[0], t.to);
        if (kind.equals("X") && took >= 3000) all.add(new Object[]{thread, t});
    }

    /** How long one thread was busy within the standstill, and with what: each task's own time, without that of its parts. */
    private static JSONObject sum(List<Task> l, long from, long to) throws JSONException {
        l.sort((a, b) -> a.from != b.from ? Long.compare(a.from, b.from) : Long.compare(b.to, a.to));
        ArrayDeque<Task> open = new ArrayDeque<>();
        long busy = 0, cpu = 0;
        for (Task t : l) {
            while (!open.isEmpty() && open.peek().to <= t.from) open.pop();
            long part = Math.min(t.to, to) - Math.max(t.from, from);
            if (open.isEmpty()) {
                busy += part;
                cpu += t.to > t.from ? t.cpu * part / (t.to - t.from) : 0;
            } else open.peek().inside += part;
            open.push(t);
        }
        Map<String, Long> own = new HashMap<>();
        for (Task t : l) own.merge(t.name, Math.min(t.to, to) - Math.max(t.from, from) - t.inside, Long::sum);
        List<Map.Entry<String, Long>> most = new ArrayList<>(own.entrySet());
        most.sort((a, b) -> Long.compare(b.getValue(), a.getValue()));
        JSONArray did = new JSONArray();
        for (Map.Entry<String, Long> e : most.subList(0, Math.min(4, most.size())))
            if (e.getValue() >= 20_000) did.put(new JSONObject().put("name", e.getKey()).put("ms", e.getValue() / 1000));
        return new JSONObject().put("busy", busy / 1000).put("cpu", cpu / 1000).put("did", did);
    }

    /** In a few words, for reading. */
    static String guess(JSONArray who, long ms) {
        long tidy = 0, script = 0, drawing = 0, page = 0;
        for (int i = 0; i < who.length(); i++) {
            JSONObject o = who.optJSONObject(i);
            String name = o.optString("who");
            boolean main = name.contains("RendererMain");
            if (main) page = o.optLong("busy");
            if (name.contains("Gpu") || name.contains("Viz") || name.equals("RenderThread")) drawing = Math.max(drawing, o.optLong("busy"));
            JSONArray did = o.optJSONArray("did");
            for (int k = 0; main && did != null && k < did.length(); k++) {
                String n = did.optJSONObject(k).optString("name");
                if (n.contains("GC") || n.contains("Heap") || n.contains("Evacuat") || n.contains("Scaveng")) tidy += did.optJSONObject(k).optLong("ms");
                else script += did.optJSONObject(k).optLong("ms");
            }
        }
        if (tidy * 2 > ms) return "테트리오의 메모리 청소";
        if (drawing * 2 > ms && drawing >= page) return "그래픽 처리";
        if (script * 2 > ms || page * 2 > ms) return "테트리오의 계산";
        return "바쁜 작업이 안 보임";
    }

    /** Everything that was found, for copying. */
    static String all(JSONArray who) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < who.length(); i++) {
            JSONObject o = who.optJSONObject(i);
            s.append(i > 0 ? "; " : "").append(o.optString("who")).append(' ').append(o.optLong("busy")).append("ms(CPU ").append(o.optLong("cpu")).append(")");
            JSONArray did = o.optJSONArray("did");
            for (int k = 0; did != null && k < did.length(); k++) s.append(k > 0 ? ", " : ": ").append(did.optJSONObject(k).optString("name")).append(' ').append(did.optJSONObject(k).optLong("ms"));
        }
        return s.toString();
    }
}
