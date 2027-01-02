package io.github.synow1.ttrmobile;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Build;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.view.MotionEvent;
import android.view.View;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Writes down where the fingers landed while the game was played and which button got it, to find out why keys are missed.
 * It stays on this phone unless the player sends it. All places are in dp. A line each:
 * N wall clock, version, phone: a stretch of play begins, its times count from there in ms
 * R 0 to 3: how the phone is turned from here on; 1 is with its camera on the left, 3 on the right
 * L keyboard?, width, height, id:key:x:y:size:ratio...: how the buttons lie from here on
 * d time finger x y button straight lag size: a finger came down; button is - if it missed them all, straight is the one it
 *   would have been without the lines between the buttons following the hand (= for the same), lag the ms until the app
 *   heard of it, size how large the touch was
 * s time finger x y button: slid over to another; u time finger x y: went up; c time: Android took the touches away
 */
final class Touches {
    static final int MOST = 1_000_000; // bytes in each of the two files; together some four hours of play
    private static final int PLAYING = 4000;
    private final File now, old;
    private final float dp;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private StringBuilder lines = new StringBuilder();
    private long began; // 0 between two stretches
    private boolean laid; // the buttons lie as in the last L
    private String layout = "";
    private int turn = -1;

    Touches(Context c) {
        now = new File(c.getFilesDir(), "touches.txt");
        old = new File(c.getFilesDir(), "touches.old.txt");
        dp = c.getResources().getDisplayMetrics().density;
    }

    /** The buttons may lie differently now. */
    void moved() {
        laid = false;
    }

    private static String layout(PadView pad, float dp) {
        float w = pad.getWidth() / dp, h = pad.getHeight() / dp;
        StringBuilder s = new StringBuilder(String.format(Locale.ROOT, "L %d %.0f %.0f", pad.keyboard ? 1 : 0, w, h));
        for (PadView.Button b : pad.buttons())
            if (b.on) s.append(String.format(Locale.ROOT, " %s:%s:%.1f:%.1f:%.0f:%.1f", b.id, b.key.name(), b.x * w, b.y * h, b.size, b.ratio));
        return s.toString();
    }

    private StringBuilder line(char what, long at) {
        return lines.append(what).append(' ').append(at - began);
    }

    private StringBuilder place(char what, MotionEvent e, int i) {
        return line(what, e.getEventTime()).append(' ').append(e.getPointerId(i)).append(' ').append(tenth(e.getX(i))).append(' ').append(tenth(e.getY(i)));
    }

    private float tenth(float px) {
        return Math.round(px / dp * 10) / 10f;
    }

    void down(PadView pad, MotionEvent e, int i, PadView.Button b, PadView.Button straight) {
        if (began == 0) {
            began = e.getEventTime();
            lines.append("N ").append(System.currentTimeMillis() - SystemClock.uptimeMillis() + began).append(' ').append(BuildConfig.VERSION_NAME)
                .append(' ').append(Build.MODEL.replace(' ', '_')).append('\n');
            layout = "";
            laid = false;
            turn = -1;
        }
        int way = pad.getDisplay() == null ? 0 : pad.getDisplay().getRotation(); // from one side onto the other nothing is laid out anew
        if (way != turn) lines.append("R ").append(turn = way).append('\n');
        if (!laid) {
            String s = layout(pad, dp);
            if (!s.equals(layout)) lines.append(s).append('\n');
            layout = s;
            laid = true;
        }
        place('d', e, i).append(' ').append(b == null ? "-" : b.id).append(' ').append(b == straight ? "=" : straight == null ? "-" : straight.id)
            .append(' ').append(SystemClock.uptimeMillis() - e.getEventTime()).append(' ').append(Math.round(e.getTouchMajor(i) / dp)).append('\n');
        if (lines.length() > 16_000) write();
    }

    void slid(MotionEvent e, int i, PadView.Button b) {
        if (began > 0) place('s', e, i).append(' ').append(b.id).append('\n');
    }

    void up(MotionEvent e, int i) {
        if (began > 0) place('u', e, i).append('\n');
    }

    void cancelled(MotionEvent e) {
        if (began > 0) line('c', e.getEventTime()).append('\n');
    }

    /** The game is left or paused. */
    void stop() {
        began = 0;
        write();
    }

    private void write() {
        if (lines.length() == 0) return;
        byte[] b = lines.toString().getBytes(StandardCharsets.UTF_8);
        lines = new StringBuilder();
        io.execute(() -> {
            // Cut between two stretches where possible; without its N and L a part could not be read
            if (now.length() > MOST && (b[0] == 'N' || now.length() > 2 * MOST)) now.renameTo(old);
            try (FileOutputStream o = new FileOutputStream(now, true)) {
                o.write(b);
            } catch (IOException e) {
                // full: it goes on without
            }
        });
    }

    /** Everything there is, oldest first. */
    String text() {
        write();
        try {
            return io.submit(() -> {
                StringBuilder s = new StringBuilder();
                for (File f : new File[]{old, now}) if (f.exists()) s.append(new String(new AtomicFile(f).readFully(), StandardCharsets.UTF_8));
                return s.toString();
            }).get();
        } catch (ExecutionException | InterruptedException e) {
            return "";
        }
    }

    /** The stretches of play that touch this time (wall clock, ms), for the site to lay over a replay. */
    static String between(String text, long from, long to) {
        StringBuilder s = new StringBuilder("TTRTOUCH 1\n");
        for (String part : text.split("(?m)^(?=N )")) {
            if (!part.startsWith("N ")) continue;
            try {
                long began = Long.parseLong(part.split(" ", 3)[1]), last = 0;
                int at = part.lastIndexOf('\n', part.length() - 2);
                for (; at > 0 && last == 0; at = part.lastIndexOf('\n', at - 1)) // the last line with a time
                    if ("dusc".indexOf(part.charAt(at + 1)) >= 0) last = Long.parseLong(part.substring(at + 3).trim().split(" ", 2)[0]);
                if (began <= to && began + last >= from) s.append(part);
            } catch (RuntimeException e) {
                // a line cut short when the phone went off
            }
        }
        return s.toString();
    }

    void clear() {
        lines = new StringBuilder();
        began = 0;
        io.execute(() -> {
            old.delete();
            now.delete();
        });
    }

    void close() {
        stop();
        io.shutdown();
    }

    /** With the standstills, for a key that came late feels like one that was missed. */
    static String file(String text, List<JSONObject> stalls) {
        StringBuilder s = new StringBuilder("TTRTOUCH 1\n").append(text);
        for (JSONObject o : stalls) s.append("stall ").append(o.optLong("at")).append(' ').append(o.optString("who")).append(' ').append(o.optLong("ms")).append('\n');
        return s.toString();
    }

    /** One button's touches: how many, how many of them beside what is drawn, and how far from its middle on average. */
    static final class Sum {
        int n, beside;
        double x, y;
    }

    /** What is known with the buttons as they lie now. */
    static final class Seen {
        final List<float[]> at = new ArrayList<>(); // x, y in dp, and 0: on a button, 1: beside it, 2: missed them all
        final Map<String, Sum> sums = new LinkedHashMap<>();
        int n, beside, missed;
    }

    Seen seen(PadView pad) {
        Seen r = new Seen();
        Map<String, PadView.Button> by = new LinkedHashMap<>();
        for (PadView.Button b : pad.buttons()) if (b.on && !b.id.equals("esc") && !b.id.equals("retry")) by.put(b.id, b);
        float w = pad.getWidth() / dp, h = pad.getHeight() / dp;
        String mine = layout(pad, dp);
        boolean same = false;
        long last = -PLAYING;
        for (String l : text().split("\n")) {
            if (l.startsWith("N")) last = -PLAYING;
            if (l.startsWith("L")) same = l.equals(mine);
            if (!same || !l.startsWith("d ")) continue;
            String[] p = l.split(" ");
            try {
                long t = Long.parseLong(p[1]);
                float x = Float.parseFloat(p[3]), y = Float.parseFloat(p[4]);
                PadView.Button b = by.get(p[5]);
                if (p[5].equals("-") && t - last < PLAYING) { // after a while without a key it was meant for TETR.IO's own buttons
                    r.missed++;
                    r.at.add(new float[]{x, y, 2});
                }
                if (!p[5].equals("-")) last = t;
                if (b == null) continue;
                float dx = x - b.x * w, dy = y - b.y * h, flat = b.half() - b.size / 2;
                dx = dx > 0 ? Math.max(0, dx - flat) : Math.min(0, dx + flat);
                boolean beside = Math.hypot(dx, dy) > b.size / 2;
                Sum s = r.sums.computeIfAbsent(b.id, k -> new Sum());
                s.n++;
                s.x += dx;
                s.y += dy;
                r.n++;
                if (beside) {
                    s.beside++;
                    r.beside++;
                }
                r.at.add(new float[]{x, y, beside ? 1 : 0});
            } catch (RuntimeException e) {
                // a line cut short when the phone went off
            }
        }
        for (Sum s : r.sums.values()) {
            s.x /= s.n;
            s.y /= s.n;
        }
        return r;
    }

    private static final int[] COLORS = {0x66FFECD6, 0xCCFF9A3C, 0xFFFF5566};

    /** The buttons as they lie, with a dot for each touch. */
    static final class Picture extends View {
        private final PadView pad;
        private final Seen seen;
        private final float dp = getResources().getDisplayMetrics().density;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        Picture(Context c, PadView pad, Seen seen) {
            super(c);
            this.pad = pad;
            this.seen = seen;
            paint.setTextAlign(Paint.Align.CENTER);
        }

        @Override
        protected void onMeasure(int w, int h) {
            int width = MeasureSpec.getSize(w);
            setMeasuredDimension(width, Math.round(width * (float) pad.getHeight() / Math.max(1, pad.getWidth())));
        }

        @Override
        protected void onDraw(Canvas c) {
            float k = (float) getWidth() / pad.getWidth() * dp, w = pad.getWidth() / dp, h = pad.getHeight() / dp; // k: pixels here for a dp there
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(0xFF0E0B09);
            c.drawRoundRect(0, 0, getWidth(), getHeight(), 12 * dp, 12 * dp, paint);
            for (PadView.Button b : pad.buttons()) {
                if (!b.on) continue;
                float x = b.x * w * k, y = b.y * h * k, r = b.size / 2 * k, half = b.half() * k;
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(0xFF2A221B);
                c.drawRoundRect(x - half, y - r, x + half, y + r, r * .62f, r * .62f, paint);
                paint.setColor(0x88FFECD6);
                paint.setTextSize(r * .6f);
                c.drawText(b.key == Keys.SPACE ? "Space" : b.key.label, x, y - (paint.ascent() + paint.descent()) / 2, paint);
            }
            for (int kind = 0; kind < 3; kind++) {
                paint.setColor(COLORS[kind]);
                for (float[] p : seen.at) if (p[2] == kind) c.drawCircle(p[0] * k, p[1] * k, (kind == 0 ? 1.3f : 2) * dp, paint);
            }
        }
    }
}
