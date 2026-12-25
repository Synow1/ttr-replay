package io.github.synow1.ttrmobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.util.Map;
import java.util.HashMap;
import java.io.ByteArrayInputStream;

/** Two pages, one shown at a time: the TTR Mobile site, and TETR.IO itself with buttons over it. */
public final class MainActivity extends Activity {
    static final String SITE = "https://synow1.github.io/ttr-replay/";
    static final String GAME = "https://tetr.io/";
    private static final int PICK_FILE = 1;
    private static final int BG = 0xFF060504;

    static MainActivity now; // the one on screen
    static String testPage; // debug builds: shown in place of TETR.IO

    SharedPreferences prefs;
    private FrameLayout root;
    WebView site;
    FrameLayout play; // the game, the buttons and their menu
    WebView game;
    PadView pad;
    GameMenu menu;
    final Updater updater = new Updater(this);
    final Stalls stalls = new Stalls(this);
    boolean watching; // TETR.IO shows a replay, so no buttons
    private View full; // what a page shows full screen
    private WebChromeClient.CustomViewCallback fullDone;
    private ValueCallback<Uri[]> picking;
    private long backAt;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        now = this;
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            fit(in);
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets();
        });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        openSite(SITE);
    }

    /** Keeps the site clear of the system bars and both pages clear of the keyboard. The game uses the whole screen. */
    private void fit(WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            int ime = in.getInsets(WindowInsets.Type.ime()).bottom;
            if (playing() || full != null) root.setPadding(0, 0, 0, ime);
            else root.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime));
        } else if (playing() || full != null) root.setPadding(0, 0, 0, 0);
        else root.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
    }

    boolean playing() {
        return play != null && play.getVisibility() == View.VISIBLE;
    }

    /** Hides the system bars while playing or full screen, and turns the screen the way it is wanted. */
    void applyWindow() {
        boolean whole = playing() || full != null;
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                if (whole) c.hide(WindowInsets.Type.systemBars());
                else c.show(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(!whole ? 0
                : View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
        int turn = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        if (full != null) turn = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        else if (playing()) turn = prefs.getBoolean("tall", false) ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        setRequestedOrientation(turn);
        String at = site == null ? null : site.getUrl();
        boolean awake = whole || (at != null && at.contains("watch.html"));
        if (awake) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root.requestApplyInsets();
    }

    // ---------------------------------------------------------------- web pages

    @SuppressLint("SetJavaScriptEnabled")
    private WebView web(android.content.Context context) {
        WebView w = new WebView(context);
        w.setBackgroundColor(BG);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        w.setWebChromeClient(new Chrome());
        return w;
    }

    private void openSite(String url) {
        site = web(this);
        WebSettings s = site.getSettings();
        s.setUserAgentString(s.getUserAgentString() + " TTRMobile/" + BuildConfig.VERSION_NAME);
        site.addJavascriptInterface(new SiteBridge(this), "TTRApp"); // this view never leaves the site
        site.setWebViewClient(new SiteClient());
        root.addView(site, 0, new FrameLayout.LayoutParams(-1, -1));
        site.loadUrl(url);
    }

    static boolean isSite(Uri u) {
        return "https".equals(u.getScheme()) && "synow1.github.io".equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/ttr-replay/");
    }

    static boolean isGame(Uri u) {
        return "https".equals(u.getScheme()) && "tetr.io".equals(u.getHost());
    }

    void outside(Uri u) {
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme()) && !"mailto".equals(u.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            say("열 수 있는 앱이 없어요");
        }
    }

    private final class SiteClient extends WebViewClient {
        private final LiveApi live = new LiveApi();

        @Override
        public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!r.isForMainFrame() || isSite(u)) return false;
            if (isGame(u)) play(u.toString());
            else outside(u);
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path = u.getEncodedPath();
            if (!isSite(u) || path == null || !path.startsWith(LiveApi.PREFIX + "/")) return null;
            return live.open(path.substring(LiveApi.PREFIX.length()) + (u.getEncodedQuery() == null ? "" : "?" + u.getEncodedQuery()));
        }

        @Override
        public void doUpdateVisitedHistory(WebView w, String url, boolean reload) {
            applyWindow();
        }

        @Override
        public void onReceivedError(WebView w, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) offline(w, r.getUrl().toString());
        }

        @Override
        public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail d) {
            root.removeView(w);
            w.destroy();
            openSite(SITE);
            return true;
        }
    }

    private void offline(WebView w, String url) {
        String to = url.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;");
        w.loadDataWithBaseURL(url, "<meta name=viewport content='width=device-width'><style>body{background:#060504;color:#fff;font:16px sans-serif;display:grid;place-content:center;text-align:center;height:90vh;margin:0}"
            + "p{color:#b3a697}a{color:#1a0f04;background:#ff9a3c;padding:14px 26px;border-radius:16px;text-decoration:none;font-weight:700}</style>"
            + "<b>인터넷에 연결되지 않았어요</b><p>연결을 확인하고 다시 눌러 주세요</p><div><a href=\"" + to + "\">다시 시도</a></div>", "text/html", "utf-8", url);
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = done;
            Intent i = params.createIntent();
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(i, PICK_FILE);
            } catch (ActivityNotFoundException e) {
                picking = null;
                say("파일을 고를 앱이 없어요");
                return false;
            }
            return true;
        }

        @Override
        public void onShowCustomView(View v, CustomViewCallback done) {
            if (full != null) {
                done.onCustomViewHidden();
                return;
            }
            full = v;
            fullDone = done;
            v.setBackgroundColor(BG);
            root.addView(v, new FrameLayout.LayoutParams(-1, -1));
            applyWindow();
        }

        @Override
        public void onHideCustomView() {
            if (full == null) return;
            root.removeView(full);
            full = null;
            fullDone.onCustomViewHidden();
            applyWindow();
        }

        @Override
        public Bitmap getDefaultVideoPoster() {
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILE || picking == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[]{data.getData()};
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    // ---------------------------------------------------------------- the game

    /** Shows the game, at an address of its own when one is given. */
    void play(String url) {
        boolean replay = url != null && Uri.parse(url).getEncodedFragment() != null && Uri.parse(url).getEncodedFragment().startsWith("R:");
        if (play == null) {
            play = new FrameLayout(this);
            root.addView(play, new FrameLayout.LayoutParams(-1, -1));
            pad = new PadView(this, prefs, new PadView.Listener() {
                @Override
                public void key(Keys k, boolean down) {
                    press(k, down);
                }

                @Override
                public void picked(PadView.Button b) {
                    menu.picked(b);
                }

                @Override
                public void fitted() {
                    menu.fitted();
                }

                @Override
                public void hands(int fingers) {
                    menu.hands(fingers);
                }
            });
            play.addView(pad, new FrameLayout.LayoutParams(-1, -1));
            menu = new GameMenu(this, play);
            play.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
                if (r - l != or - ol || b - t != ob - ot) v.post(this::place);
            });
        }
        play.setVisibility(View.VISIBLE);
        play.bringToFront();
        site.onPause();
        site.setVisibility(View.GONE);
        if (game == null) openGame(url);
        else {
            game.onResume();
            if (url != null && !url.equals(GAME)) {
                game.loadUrl(url);
                game.reload(); // the address differs only after the #, which alone loads nothing
            }
        }
        watching = replay;
        applyWindow();
        menu.watching(replay);
        setPad(!replay && prefs.getBoolean("pad", true));
        game.requestFocus();
        stalls.start();
        if (!replay && !prefs.getBoolean("told", false)) {
            prefs.edit().putBoolean("told", true).apply();
            say("위쪽 ≡ 에서 버튼 위치와 크기를 바꿀 수 있어요");
        }
    }

    // TETR.IO's own visitor counter (Matomo). The game does not need it, and nearly every standstill came with a request to it
    private static final String COUNTER = "moon.kagari.moe";
    private volatile boolean quiet; // the counter is kept out; read from a thread of the WebView's own

    boolean quiet() {
        return prefs.getBoolean("quiet", true);
    }

    /** An empty answer, as if from the server: nothing is sent and the page sees no error to repeat. */
    private static WebResourceResponse nothing(WebResourceRequest r) {
        Map<String, String> head = new HashMap<>();
        String from = r.getRequestHeaders().get("Origin");
        head.put("Access-Control-Allow-Origin", from == null ? "*" : from);
        if (from != null) head.put("Access-Control-Allow-Credentials", "true");
        String path = r.getUrl().getPath();
        boolean script = path != null && path.endsWith(".js");
        return new WebResourceResponse(script ? "application/javascript" : "text/plain", "utf-8", script ? 200 : 204, script ? "OK" : "No Content",
            head, new ByteArrayInputStream(new byte[0]));
    }

    void openGame(String url) {
        quiet = quiet();
        if (game != null) {
            if (url == null) url = game.getUrl();
            play.removeView(game);
            game.destroy();
        }
        game = web(this);
        WebSettings s = game.getSettings();
        s.setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(game, true);
        zoom();
        game.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                if (!r.isForMainFrame() || isGame(r.getUrl())) return false;
                if (isSite(r.getUrl())) leave();
                else outside(r.getUrl());
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                stalls.fetching(r.getUrl().getHost());
                return quiet && COUNTER.equals(r.getUrl().getHost()) ? nothing(r) : null; // everything else loads as it would
            }

            @Override
            public void onReceivedError(WebView w, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) offline(w, r.getUrl().toString());
            }

            @Override
            public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail d) {
                play.removeView(w);
                w.destroy();
                game = null;
                openGame(GAME);
                say("게임이 멈춰서 다시 열었어요");
                return true;
            }
        });
        play.addView(game, 0, new FrameLayout.LayoutParams(-1, -1));
        place();
        if (BuildConfig.DEBUG && testPage != null) game.loadDataWithBaseURL(GAME, testPage, "text/html", "utf-8", null);
        else game.loadUrl(url == null ? GAME : url);
    }

    void reload() {
        quiet = quiet();
        game.reload();
    }

    /** Upright, the game takes the top and leaves the rest to the buttons. */
    private void place() {
        if (game == null) return;
        boolean split = play.getHeight() > play.getWidth() && pad.getVisibility() == View.VISIBLE;
        int h = split ? Math.round(play.getHeight() * .58f) : ViewGroup.LayoutParams.MATCH_PARENT;
        ViewGroup.LayoutParams p = game.getLayoutParams();
        if (p.height == h) return;
        p.height = h;
        game.setLayoutParams(p);
    }

    int zoomPercent() {
        return prefs.getInt("zoom", 60);
    }

    /** TETR.IO is laid out for a monitor: showing it smaller gives it the room it expects. */
    void zoom() {
        game.setInitialScale(Math.round(getResources().getDisplayMetrics().density * zoomPercent()));
    }

    void showPad(boolean on) {
        prefs.edit().putBoolean("pad", on).apply();
        setPad(on);
    }

    private void setPad(boolean on) {
        pad.releaseAll();
        pad.setVisibility(on ? View.VISIBLE : View.GONE);
        pad.reveal();
        menu.padShown(on);
        place();
    }

    private void press(Keys k, boolean down) {
        if (game == null) return;
        long now = SystemClock.uptimeMillis();
        game.dispatchKeyEvent(new KeyEvent(now, now, down ? KeyEvent.ACTION_DOWN : KeyEvent.ACTION_UP, k.code, 0, 0,
            KeyCharacterMap.VIRTUAL_KEYBOARD, k.scan, 0, InputDevice.SOURCE_KEYBOARD));
    }

    /** Back to the site. The game stays as it is until it is opened again. */
    void leave() {
        stalls.stop();
        pad.releaseAll();
        menu.close();
        if (watching) { // a replay would go on out of sight, and PLAY should open the game, not the replay
            watching = false;
            play.removeView(game);
            game.destroy();
            game = null;
        } else game.onPause();
        play.setVisibility(View.GONE);
        site.setVisibility(View.VISIBLE);
        site.onResume();
        site.requestFocus();
        applyWindow();
    }

    // ---------------------------------------------------------------- the rest

    void back() {
        if (full != null) site.getWebChromeClient().onHideCustomView();
        else if (playing()) {
            if (!menu.close()) {
                if (watching) leave();
                else menu.open();
            }
        } else if (site.canGoBack()) site.goBack();
        else if (SystemClock.uptimeMillis() - backAt < 2500) finish();
        else {
            backAt = SystemClock.uptimeMillis();
            say("한 번 더 누르면 꺼져요");
        }
    }

    @Override
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        back();
    }

    void say(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onPause() {
        super.onPause();
        stalls.stop();
        if (pad != null) pad.releaseAll();
        if (playing()) game.onPause();
        else site.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        updater.resumed();
        if (playing()) {
            game.onResume();
            stalls.start();
        } else site.onResume();
        applyWindow();
    }

    @Override
    protected void onDestroy() {
        if (now == this) now = null;
        root.removeAllViews();
        site.destroy();
        if (game != null) game.destroy();
        super.onDestroy();
    }
}
