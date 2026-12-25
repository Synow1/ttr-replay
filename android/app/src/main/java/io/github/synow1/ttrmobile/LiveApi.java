package io.github.synow1.ttrmobile;

import android.os.SystemClock;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Looks any player up for the site's pages. TETRA CHANNEL does not answer other sites in a browser, so the app asks.
 * One request a second, and an answer is used again for two minutes, as the API asks of its users.
 */
final class LiveApi {
    /** The site asks here: https://synow1.github.io/ttr-replay/live/api/… */
    static final String PREFIX = "/ttr-replay/live";
    private static final Pattern ALLOWED = Pattern.compile("^/api/(general|users|records|news|labs|achievements)/[\\w./:-]*(\\?[\\w=&.:-]*)?$");
    private static final long KEEP = 120_000, GAP = 1050;
    private static final byte[] FAILED = "{\"success\":false}".getBytes(StandardCharsets.UTF_8);

    private static final class Answer {
        byte[] body;
        long at;
    }

    private final Map<String, Answer> answers = new HashMap<>();
    private final String session = "ttr-mobile-" + System.currentTimeMillis();
    private long next; // no request before this

    /** Answers at once; the request itself is made when the page reads the body, so other files need not wait. */
    WebResourceResponse open(String path) {
        InputStream body = new InputStream() {
            private InputStream in;

            private InputStream in() {
                if (in == null) in = new ByteArrayInputStream(ALLOWED.matcher(path).matches() ? get(path) : FAILED);
                return in;
            }

            @Override
            public int read() throws IOException {
                return in().read();
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                return in().read(b, off, len);
            }
        };
        return new WebResourceResponse("application/json", "utf-8", body);
    }

    private synchronized byte[] get(String path) {
        long now = SystemClock.elapsedRealtime();
        answers.values().removeIf(a -> now - a.at > KEEP);
        Answer kept = answers.get(path);
        if (kept != null) return kept.body;
        HttpURLConnection c = null;
        try {
            Thread.sleep(Math.max(0, next - now));
            next = SystemClock.elapsedRealtime() + GAP; // counted from the start: the time an answer takes is not added
            c = (HttpURLConnection) new URL("https://ch.tetr.io" + path).openConnection();
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            c.setRequestProperty("User-Agent", "TTR-Mobile/" + BuildConfig.VERSION_NAME);
            c.setRequestProperty("X-Session-ID", session);
            if (c.getResponseCode() == 429) next += 5000; // too many for it
            InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream();
            if (in == null) return FAILED;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            if (out.size() == 0 || out.toByteArray()[0] != '{') return FAILED;
            if (c.getResponseCode() < 400) {
                Answer a = new Answer();
                a.body = out.toByteArray();
                a.at = SystemClock.elapsedRealtime();
                answers.put(path, a);
            }
            return out.toByteArray();
        } catch (IOException e) {
            return FAILED;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return FAILED;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
