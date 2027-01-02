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
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Display;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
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

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.HashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
    Touches touches;
    boolean watching; // TETR.IO shows a replay, so no buttons
    private View full; // what a page shows full screen
    private WebChromeClient.CustomViewCallback fullDone;
    private ValueCallback<Uri[]> picking;
    private boolean resumed;
    private boolean typing; // the keyboard is up over the game
    private boolean forget; // home is the bottom again: what was opened before it goes from the history
    private boolean restore; // the game was open when Android ended the app
    private String gone; // the replay whose page ended in the background, to open again
    private long pausedAt, crashedAt;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        now = this;
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        calm = new Calm(this);
        touches = new Touches(this);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);
        peek = new Peek(this, root);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            fit(in);
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets();
        });
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        if (Build.VERSION.SDK_INT >= 29) getSystemService(PowerManager.class).addThermalStatusListener(warmth = this::warmed);
        // Android may have ended the app in the background: it comes back where it was
        String at = saved == null ? null : saved.getString("at");
        boolean fresh = saved == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0;
        String sent = fresh ? sent(getIntent()) : null;
        openSite(sent != null ? sent : at != null && isSite(Uri.parse(at)) ? at : SITE);
        restore = saved != null && saved.getBoolean("play");
        root.post(() -> {
            if (restore) play(null); // unless a link was sent meanwhile
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("at", site.getUrl());
        out.putBoolean("play", playing() && !watching);
    }

    // ---------------------------------------------------------------- links sent from other apps

    private static final Pattern REPLAY = Pattern.compile("[#?&]R:([\\w-]{8,64})"), USER = Pattern.compile("(?:tetr\\.io|ttr-replay)/(?:#/)?u/([\\w-]{1,32})");

    /** The page of ours for the replay or player in a text shared with the app; null if there is none in it. */
    private String sent(Intent i) {
        if (!Intent.ACTION_SEND.equals(i.getAction())) return null;
        CharSequence text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        Matcher replay = REPLAY.matcher(text == null ? "" : text), user = USER.matcher(text == null ? "" : text);
        // An address of its own each time: with the viewer open, one that differs only after the # would load nothing
        if (replay.find()) return SITE + "watch.html?" + System.currentTimeMillis() + "#R:" + replay.group(1);
        if (user.find()) return SITE + "#/u/" + user.group(1);
        say("리플레이나 프로필 링크가 아니에요");
        return null;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String url = sent(i);
        if (url == null) return;
        restore = false;
        if (playing()) leave();
        load(site, url);
    }

    // ---------------------------------------------------------------- the window

    /** Keeps the site clear of the system bars and both pages clear of the keyboard. The game uses the whole screen. */
    private void fit(WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            int ime = in.getInsets(WindowInsets.Type.ime()).bottom;
            type(playing() && ime > 0);
            if (playing() || full != null) root.setPadding(0, 0, 0, ime);
            else root.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime));
        } else if (playing() || full != null) root.setPadding(0, 0, 0, 0);
        else root.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
    }

    /** What the keyboard leaves of the screen is for the page: the touch buttons would lie over the field written in. */
    private void type(boolean on) {
        if (on == typing) return;
        typing = on;
        menu.typing(on);
        setPad(!watching && prefs.getBoolean("pad", true));
    }

    boolean playing() {
        return play != null && play.getVisibility() == View.VISIBLE && !peek.on;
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
        WindowManager.LayoutParams a = getWindow().getAttributes();
        float hz = playing() ? hz() : 0;
        if (a.preferredRefreshRate != hz) {
            a.preferredRefreshRate = hz;
            getWindow().setAttributes(a);
            if (Build.VERSION.SDK_INT >= 35 && game != null && hz > 0) game.setRequestedFrameRate(hz);
        }
        String at = site == null ? null : site.getUrl();
        boolean awake = whole || peek.on || (at != null && at.contains("watch.html"));
        if (awake) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root.requestApplyInsets();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        stalls.trimmed();
    }

    Calm calm;
    Peek peek; // the game as a small window over the site
    boolean hot;
    private PowerManager.OnThermalStatusChangedListener warmth;

    /** A phone that slows itself down against the heat stutters: fewer pictures a second then, until it is cool again. */
    private void warmed(int status) {
        boolean now = status >= PowerManager.THERMAL_STATUS_MODERATE || hot && status > PowerManager.THERMAL_STATUS_NONE;
        if (now == hot) return;
        hot = now;
        applyWindow();
    }

    /** Pictures a second for the game. */
    private float hz() {
        return hot || prefs.getBoolean("sixty", false) ? 60 : fastest();
    }

    /** From Android 15 on, a game gets 60 pictures a second unless it asks for what the screen can do. */
    private float fastest() {
        Display d = root.getDisplay();
        if (d == null) return 0;
        Display.Mode now = d.getMode();
        float best = now.getRefreshRate();
        for (Display.Mode m : d.getSupportedModes())
            if (m.getPhysicalWidth() == now.getPhysicalWidth() && m.getPhysicalHeight() == now.getPhysicalHeight()) best = Math.max(best, m.getRefreshRate());
        return best;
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

    /** Notes the whole address too: when it cannot be reached, WebView may name it without the part after the #. */
    private static void load(WebView w, String url) {
        w.setTag(url);
        w.loadUrl(url);
    }

    private void openSite(String url) {
        site = web(this);
        WebSettings s = site.getSettings();
        s.setUserAgentString(s.getUserAgentString() + " TTRMobile/" + BuildConfig.VERSION_NAME);
        site.addJavascriptInterface(new SiteBridge(this), "TTRApp"); // this view never leaves the site
        site.setWebViewClient(new SiteClient());
        root.addView(site, 0, new FrameLayout.LayoutParams(-1, -1));
        load(site, url);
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
            if (!r.isForMainFrame()) return false;
            if (isSite(u)) {
                w.setTag(u.toString());
                return false;
            }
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
            if (forget) w.clearHistory();
            forget = false;
            applyWindow();
        }

        @Override
        public void onReceivedError(WebView w, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) offline(w, r.getUrl().toString());
        }

        @Override
        public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail d) {
            String at = w.getUrl();
            root.removeView(w);
            w.destroy();
            // back to the page it was on, unless that page is what does it
            boolean again = crashedAt > 0 && SystemClock.elapsedRealtime() - crashedAt < 60_000;
            crashedAt = SystemClock.elapsedRealtime();
            openSite(!again && at != null && isSite(Uri.parse(at)) ? at : SITE);
            if (playing() || !resumed) site.onPause();
            if (playing()) site.setVisibility(View.GONE);
            return true;
        }
    }

    private void offline(WebView w, String url) {
        String whole = (String) w.getTag();
        if (whole != null && whole.split("#")[0].equals(url.split("#")[0])) url = whole;
        String to = url.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;");
        // The page has an address of its own: from the same one, a link that differs only after the # loads nothing
        w.loadDataWithBaseURL(SITE + "offline", "<meta name=viewport content='width=device-width'><style>body{background:#060504;color:#fff;font:16px sans-serif;display:grid;place-content:center;text-align:center;height:90vh;margin:0}"
            + "p{color:#b3a697}a{color:#1a0f04;background:#ff9a3c;padding:14px 26px;border-radius:16px;text-decoration:none;font-weight:700}</style>"
            + "<b>연결하지 못했어요</b><p>인터넷을 확인하고 다시 눌러 주세요</p><div><a href=\"" + to + "\">다시 시도</a></div>", "text/html", "utf-8", url);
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
        if (peek.on && url != null && !url.equals(GAME)) { // it would end the search for an opponent
            say("작은 창의 게임을 닫고 다시 눌러 주세요");
            return;
        }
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
                public void tap(float x, float y, long down, long up) {
                    tapGame(x, y, down, up);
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
            pad.touches = touches;
            play.addView(pad, new FrameLayout.LayoutParams(-1, -1));
            menu = new GameMenu(this, play);
            play.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
                if (r - l != or - ol || b - t != ob - ot) v.post(() -> {
                    place();
                    menu.turned();
                });
            });
        }
        if (peek.on) {
            peek.hide();
            menu.typing(false);
        }
        play.setVisibility(View.VISIBLE);
        play.bringToFront();
        site.onPause();
        site.setVisibility(View.GONE);
        if (game != null && url != null && !url.equals(GAME)) closeGame(); // the address differs only after the #, which alone loads nothing
        if (game == null) openGame(url);
        else game.onResume();
        watching = replay;
        applyWindow();
        menu.watching(replay);
        setPad(!replay && prefs.getBoolean("pad", true));
        game.requestFocus();
        stalls.start();
        calm.set(resumed);
        if (!replay && !prefs.getBoolean("told", false)) {
            prefs.edit().putBoolean("told", true).apply();
            pad.setKeyboard(false); // most hold the phone; written down, so that it stays
            pad.post(menu::welcome);
        }
    }

    // TETR.IO's own visitor counter (Matomo). The game does not need it, and nearly every standstill came with a request to it
    private static final String COUNTER = "moon.kagari.moe";
    private volatile boolean quiet; // the counter is kept out; read from a thread of the WebView's own

    // TETR.IO's advertisements all come through Freestar (pub.network), which then calls on the others
    private static final String[] ADS = {"pub.network", "primis.tech", "doubleclick.net", "googlesyndication.com", "googletagservices.com", "amazon-adsystem.com"};
    private volatile boolean plain; // no advertisements

    boolean quiet() {
        return prefs.getBoolean("quiet", true);
    }

    /** On unless the player lets them come. (It was off in 2.2.0, under the name "plain".) */
    boolean plain() {
        return prefs.getBoolean("noads", true);
    }

    // Whom the page asked since it was loaded: {let through, kept out}. Only names of servers, for the player to look at and send
    private final Map<String, int[]> asked = new TreeMap<>();

    /** The empty answer for what is not wanted, null for everything else, which loads as it would. */
    private WebResourceResponse answer(WebResourceRequest r) {
        String host = r.getUrl().getHost();
        stalls.fetching(host);
        boolean out = unwanted(host);
        if (host != null) synchronized (asked) {
            if (asked.size() < 500 || asked.containsKey(host)) asked.computeIfAbsent(host, h -> new int[2])[out ? 1 : 0]++;
        }
        return out ? nothing(r) : null;
    }

    /** The servers that were let through, or those kept out, with how often. */
    List<String> asked(boolean out) {
        List<String> l = new ArrayList<>();
        synchronized (asked) {
            asked.forEach((host, n) -> {
                if (n[out ? 1 : 0] > 0) l.add(host + " " + n[out ? 1 : 0]);
            });
        }
        return l;
    }

    /** Whether the page that is open now was loaded without advertisements. */
    boolean plainNow() {
        return plain;
    }

    /** Before the page is loaded: what the settings say now. */
    private void begin() {
        quiet = quiet();
        plain = plain();
        synchronized (asked) {
            asked.clear();
        }
    }

    private boolean unwanted(String host) {
        if (host == null) return false;
        if (quiet && host.equals(COUNTER)) return true;
        if (plain) for (String ad : ADS) if (host.equals(ad) || host.endsWith("." + ad)) return true;
        return false;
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

    private void openGame(String url) {
        begin();
        // What a page's service worker fetches does not come by the client of the WebView
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
                return answer(r);
            }
        });
        game = web(this);
        WebSettings s = game.getSettings();
        s.setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(game, true);
        zoom();
        if (Build.VERSION.SDK_INT >= 35) game.setRequestedFrameRate(hz());
        // What the page makes itself (blob:, data:) could only be read by code put into it
        game.setDownloadListener((from, agent, disposition, mime, size) -> {
            if (from.startsWith("https:")) outside(Uri.parse(from));
            else say("이 파일은 앱에서 받을 수 없어요. PC에서 받아 주세요");
        });
        game.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                if (isGame(r.getUrl())) {
                    w.setTag(r.getUrl().toString());
                    return false;
                }
                if (isSite(r.getUrl())) leave();
                else outside(r.getUrl());
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                return answer(r);
            }

            @Override
            public void onReceivedError(WebView w, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) offline(w, r.getUrl().toString());
            }

            @Override
            public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail d) {
                gone = watching ? (String) w.getTag() : null;
                closeGame();
                if (peek.on) {
                    leave();
                    say("게임이 멈춰서 닫혔어요");
                } else if (playing() && resumed) { // else it opens when it is looked at again
                    openGame(gone);
                    game.requestFocus();
                    say("게임이 멈춰서 다시 열었어요");
                }
                return true;
            }
        });
        play.addView(game, 0, new FrameLayout.LayoutParams(-1, -1));
        place();
        if (BuildConfig.DEBUG && testPage != null) game.loadDataWithBaseURL(GAME, testPage, "text/html", "utf-8", null);
        else load(game, url == null ? GAME : url);
    }

    private void closeGame() {
        play.removeView(game);
        game.destroy();
        game = null;
    }

    void reload() {
        begin();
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
        pad.setVisibility(!on ? View.GONE : typing ? View.INVISIBLE : View.VISIBLE);
        pad.reveal();
        menu.padShown(on);
        place();
    }

    private void press(Keys k, boolean down) {
        if (game == null) return;
        if (down) menu.pressed(k);
        long now = SystemClock.uptimeMillis();
        game.dispatchKeyEvent(new KeyEvent(now, now, down ? KeyEvent.ACTION_DOWN : KeyEvent.ACTION_UP, k.code, 0, 0,
            KeyCharacterMap.VIRTUAL_KEYBOARD, k.scan, 0, InputDevice.SOURCE_KEYBOARD));
    }

    /** A touch on TETR.IO's page itself, at a place of the pad over it. */
    private void tapGame(float x, float y, long down, long up) {
        if (game == null) return;
        int[] a = new int[2], b = new int[2];
        pad.getLocationInWindow(a);
        game.getLocationInWindow(b);
        x += a[0] - b[0];
        y += a[1] - b[1];
        if (x < 0 || y < 0 || x >= game.getWidth() || y >= game.getHeight()) return;
        for (int what : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent e = MotionEvent.obtain(down, what == MotionEvent.ACTION_DOWN ? down : up, what, x, y, 0);
            e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            game.dispatchTouchEvent(e);
            e.recycle();
        }
    }

    /** To the site with the game in a small window: it goes on, for instance with the search for an opponent. */
    void aside() {
        if (game == null || watching || peek.on) return;
        stalls.stop();
        touches.stop();
        calm.set(false);
        pad.releaseAll();
        menu.close();
        menu.typing(true); // no bar in the small one
        if (pad.getVisibility() == View.VISIBLE) pad.setVisibility(View.INVISIBLE);
        site.setVisibility(View.VISIBLE);
        site.onResume();
        site.requestFocus();
        peek.show(play, game.getWidth(), game.getHeight());
        applyWindow();
    }

    /** Back to the site. The game stays as it is until it is opened again. */
    void leave() {
        if (peek.on) {
            peek.hide();
            menu.typing(false);
        }
        stalls.stop();
        touches.stop();
        calm.set(false);
        pad.releaseAll();
        menu.close();
        if (game != null) {
            if (watching) closeGame(); // a replay would go on out of sight, and PLAY should open the game, not the replay
            else game.onPause();
        }
        watching = false;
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
        } else siteBack();
    }

    /** The page is asked first: it closes a sheet of its own, if one is open. One that does not answer is left all the same. */
    private void siteBack() {
        WebView w = site;
        boolean[] done = {false};
        Runnable go = () -> {
            if (done[0] || w != site || playing()) return;
            done[0] = true;
            if (w.canGoBack()) w.goBack();
            else if (w.getUrl() == null || atHome()) moveTaskToBack(true); // stays loaded, so coming back is quick
            else { // opened here by a link or after a restart
                forget = true;
                load(w, SITE);
            }
        };
        root.postDelayed(go, 300);
        w.evaluateJavascript("!!(window.ttrBack&&ttrBack())", r -> {
            if ("true".equals(r)) done[0] = true;
            else go.run();
        });
    }

    private boolean atHome() {
        Uri u = Uri.parse(String.valueOf(site.getUrl()));
        String page = u.getEncodedFragment();
        return isSite(u) && !u.getPath().endsWith("watch.html") && (page == null || page.isEmpty() || page.equals("/"));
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
        resumed = false;
        pausedAt = SystemClock.elapsedRealtime();
        stalls.stop();
        touches.stop();
        calm.set(false);
        if (pad != null) pad.releaseAll();
        if (!playing()) site.onPause();
        if (game != null && (playing() || peek.on)) game.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        updater.resumed();
        calm.resumed();
        if (playing()) {
            calm.set(true);
            if (game == null) play(gone); // its process ended meanwhile
            else {
                game.onResume();
                stalls.start();
            }
        } else {
            site.onResume();
            if (peek.on) game.onResume();
            // The page would go on showing the numbers of that day; without a connection those are better than none
            if (pausedAt > 0 && SystemClock.elapsedRealtime() - pausedAt > 6 * 3600_000 && atHome())
                site.evaluateJavascript("fetch(location.pathname,{cache:'no-store'}).then(r=>{if(r.ok)location.reload()}).catch(()=>{})", null);
        }
        applyWindow();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 29) getSystemService(PowerManager.class).removeThermalStatusListener(warmth);
        if (now == this) now = null;
        touches.close();
        root.removeAllViews();
        site.destroy();
        if (game != null) game.destroy();
        super.onDestroy();
    }
}
