package io.github.synow1.ttrmobile;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

/** window.TTRApp on the site's pages. Called off the main thread. */
final class SiteBridge {
    private final MainActivity app;
    private Uri file;
    private OutputStream out;
    private Uri saved; // the last one finished

    SiteBridge(MainActivity app) {
        this.app = app;
    }

    @JavascriptInterface
    public int version() {
        return BuildConfig.VERSION_CODE;
    }

    @JavascriptInterface
    public void play() {
        app.runOnUiThread(() -> app.play(null));
    }

    @JavascriptInterface
    public void update() {
        app.runOnUiThread(app.updater::start);
    }

    /** Where the fingers landed between two moments (wall clock, ms), as in the file of Touches. From version 25. */
    @JavascriptInterface
    public String touches(double from, double to) {
        FutureTask<String> all = new FutureTask<>(() -> app.touches.text());
        app.runOnUiThread(all);
        try {
            return Touches.between(all.get(5, TimeUnit.SECONDS), (long) from, (long) to);
        } catch (Exception e) {
            return "";
        }
    }

    // A file made in the page goes to the Downloads folder, handed over in pieces

    @JavascriptInterface
    public synchronized boolean saveStart(String name, String mime) {
        saveEnd(false);
        ContentValues v = new ContentValues();
        v.put(MediaStore.Downloads.DISPLAY_NAME, name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_"));
        v.put(MediaStore.Downloads.MIME_TYPE, mime.isEmpty() ? "application/octet-stream" : mime);
        v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/TTR Mobile");
        v.put(MediaStore.Downloads.IS_PENDING, 1);
        try {
            ContentResolver r = app.getContentResolver();
            file = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            out = file == null ? null : r.openOutputStream(file);
        } catch (IOException | RuntimeException e) {
            out = null;
        }
        if (out == null) saveEnd(false);
        return out != null;
    }

    @JavascriptInterface
    public synchronized boolean savePart(String base64) {
        if (out == null) return false;
        try {
            out.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (IOException | IllegalArgumentException e) {
            saveEnd(false);
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean saveEnd(boolean good) {
        boolean ok = good && out != null;
        try {
            if (out != null) out.close();
        } catch (IOException e) {
            ok = false;
        }
        if (file != null) {
            ContentResolver r = app.getContentResolver();
            if (ok) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.IS_PENDING, 0);
                r.update(file, v, null, null);
                saved = file;
            } else r.delete(file, null, null);
        }
        out = null;
        file = null;
        return ok;
    }

    /** Offers the file saved last to other apps. */
    @JavascriptInterface
    public synchronized void share() {
        if (saved == null) return;
        Intent i = new Intent(Intent.ACTION_SEND).setType(app.getContentResolver().getType(saved)).putExtra(Intent.EXTRA_STREAM, saved).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newRawUri(null, saved));
        app.runOnUiThread(() -> app.startActivity(Intent.createChooser(i, null)));
    }
}
