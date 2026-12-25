package io.github.synow1.ttrmobile;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Gets the newest app from the site when the update button is pressed, and hands it to Android, which only takes a
 * file signed with the same key as this one. From Android 12 on it need not ask once more: the button was the question.
 */
final class Updater {
    static final String APK = MainActivity.SITE + "app/ttr-mobile.apk";
    private final MainActivity app;
    private Thread job;
    private boolean asked; // sent to the settings, to go on once back

    Updater(MainActivity app) {
        this.app = app;
    }

    void start() {
        if (job != null && job.isAlive()) return;
        if (!app.getPackageManager().canRequestPackageInstalls()) {
            asked = true;
            tell("allow", null);
            app.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())));
            return;
        }
        job = new Thread(() -> {
            File f = new File(app.getCacheDir(), "update.apk");
            try {
                download(APK, f);
                try {
                    install(f, false);
                } catch (IOException | RuntimeException e) {
                    tell("bad", full() ? "full" : null);
                }
            } catch (IOException | RuntimeException e) {
                tell("bad", full() ? "full" : "net");
            } finally {
                f.delete();
            }
        });
        job.start();
    }

    /** Back from the settings: goes on only if it was allowed. */
    void resumed() {
        if (!asked) return;
        asked = false;
        if (app.getPackageManager().canRequestPackageInstalls()) start();
        else tell("bad", "deny");
    }

    private boolean full() {
        return app.getCacheDir().getUsableSpace() < 20 << 20;
    }

    void download(String from, File to) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(from).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
            long all = c.getContentLengthLong(), got = 0;
            byte[] part = new byte[16384];
            for (int n; (n = in.read(part)) > 0; ) {
                out.write(part, 0, n);
                got += n;
                if (all > 0) tell(String.valueOf(got * 100 / all), null);
            }
            if (all > 0 && got != all) throw new IOException("cut off");
        } finally {
            c.disconnect();
        }
    }

    /** Android asks the player when `ask` is set, when it is older than 12, and when it finds a reason to. */
    void install(File f, boolean ask) throws IOException {
        PackageInstaller pi = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(app.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(ask ? PackageInstaller.SessionParams.USER_ACTION_REQUIRED : PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app", 0, f.length())) {
                byte[] part = new byte[16384];
                for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
                s.fsync(out);
            }
            // Android adds its answer to this intent, so it must stay changeable
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            tell("ask", "installing"); // it ends this app when it needs no answer
            s.commit(PendingIntent.getBroadcast(app, id, new Intent(app, Answer.class), flags).getIntentSender());
        }
    }

    /** `more` says it more exactly, for pages that know the word; older ones only hear `state`. */
    private void tell(String state, String more) {
        app.runOnUiThread(() -> app.site.evaluateJavascript("window.onTTRUpdate&&onTTRUpdate('" + state + "'" + (more == null ? "" : ",'" + more + "'") + ")", null));
    }

    /** What Android says about the file: that it wants to ask, or how it went. Not reachable by other apps. */
    public static final class Answer extends BroadcastReceiver {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context c, Intent i) {
            MainActivity app = MainActivity.now;
            if (app == null) return;
            int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (ask == null) return;
                app.updater.tell("ask", null);
                app.startActivity(ask);
            } else if (s != PackageInstaller.STATUS_SUCCESS)
                app.updater.tell("bad", s == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancel" : s == PackageInstaller.STATUS_FAILURE_STORAGE ? "full" : null);
        }
    }
}
