package io.github.synow1.ttrmobile;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.InputFilter;
import android.text.TextUtils;
import android.view.HapticFeedbackConstants;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;
import java.util.function.Consumer;

/** The ≡ over the game: its menu, and the bar for arranging the buttons. */
final class GameMenu {
    private static final int TEXT = 0xFFFFFFFF, MUTED = 0xFFB3A697, ACCENT = 0xFFFF9A3C;
    private final MainActivity app;
    private final FrameLayout over;
    private final float dp;
    private final LinearLayout handle; // stays on top of the game
    private final TextView toggle;
    private View shade; // behind the open menu
    private ScrollView scroll; // in it
    private Page page; // what it shows
    private LinearLayout bar; // in place of the menu where the game has to be seen: arranging, fitting, looks
    private PadView.Button picked;

    GameMenu(MainActivity app, FrameLayout over) {
        this.app = app;
        this.over = over;
        dp = app.getResources().getDisplayMetrics().density;
        handle = new LinearLayout(app);
        handle.setBackground(round(0xCC1C1712, 14));
        handle.setAlpha(.8f);
        handle.setBaselineAligned(false); // the two texts differ in size, and each is centred by itself
        TextView open = text("≡", 22, TEXT);
        open.setGravity(Gravity.CENTER);
        open.setContentDescription("메뉴");
        open.setBackground(ripple(0, 14));
        open.setOnClickListener(v -> {
            if (faint) bright(); // as below
            else open();
        });
        handle.addView(open, new LinearLayout.LayoutParams(px(48), px(36)));
        // TETR.IO's own menus lie under the buttons, so hiding them is one tap
        toggle = text("", 12, TEXT);
        toggle.setGravity(Gravity.CENTER);
        toggle.setBackground(ripple(0, 14));
        toggle.setOnClickListener(v -> {
            if (app.watching) app.leave();
            else if (faint) bright(); // a stray finger in the middle of a game must not take the buttons away
            else app.showPad(app.pad.getVisibility() != View.VISIBLE);
        });
        handle.addView(toggle, new LinearLayout.LayoutParams(px(72), px(36)));
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        p.topMargin = px(4);
        over.addView(handle, p);
    }

    /** Over a replay there is only the way out. */
    void watching(boolean on) {
        handle.getChildAt(0).setVisibility(on ? View.GONE : View.VISIBLE);
    }

    /** The bar would lie over the page while something is written in it. */
    void typing(boolean on) {
        handle.setVisibility(on ? View.GONE : View.VISIBLE);
    }

    private static final int REST = 4000;
    private boolean faint;
    private final Runnable rested = this::rested;

    /** New pieces come in under the bar, so it fades while the game is played. Called with every key, so it does next to nothing. */
    void pressed(Keys k) {
        if (k == Keys.ESC) bright();
        if (faint || app.watching || k == Keys.ESC || k == Keys.R) return;
        faint = true;
        handle.animate().alpha(.15f).setDuration(150);
        handle.postDelayed(rested, REST);
    }

    private void rested() {
        long left = app.pad.pressed + REST - SystemClock.uptimeMillis();
        if (left > 0) handle.postDelayed(rested, left);
        else bright();
    }

    /** Over a replay it stays a little faint, for it covers the names. */
    private void bright() {
        faint = false;
        handle.removeCallbacks(rested);
        handle.animate().alpha(app.watching ? .5f : .8f).setDuration(150);
    }

    void padShown(boolean on) {
        bright();
        if (app.watching) {
            toggle.setText("← 나가기");
            toggle.setTextColor(TEXT);
            return;
        }
        toggle.setText(on ? "버튼 숨기기" : "버튼 보이기");
        toggle.setTextColor(on ? TEXT : ACCENT);
    }

    // ---------------------------------------------------------------- menu

    /** Builds what the open menu shows; built again after every change. */
    private interface Page {
        View build();
    }

    void open() {
        if (shade != null) return;
        app.pad.releaseAll();
        bright();
        show(this::menu);
    }

    /** Side by side on a wide screen, so that nothing is out of sight there. */
    private View menu() {
        boolean wide = over.getWidth() > over.getHeight();
        LinearLayout both = list(), left = both, right = both;
        if (wide) {
            both.setOrientation(LinearLayout.HORIZONTAL);
            both.setMinimumWidth(px(600));
            for (int i = 0; i < 2; i++) {
                LinearLayout half = new LinearLayout(app);
                half.setOrientation(LinearLayout.VERTICAL);
                LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1);
                p.setMarginStart(px(i * 16));
                both.addView(half, p);
            }
            left = (LinearLayout) both.getChildAt(0);
            right = (LinearLayout) both.getChildAt(1);
        }
        left.addView(heading("버튼 배치"));
        left.addView(row("치는 방식", app.pad.keyboard ? "키보드 (놓고)" : "엄지 (들고)", v -> {
            app.pad.setKeyboard(!app.pad.keyboard);
            redo();
        }));
        if (app.pad.keyboard) left.addView(row("손가락에 맞추기", null, v -> {
            close();
            app.showPad(true);
            fit();
        }));
        left.addView(row("직접 옮기기", null, v -> {
            close();
            app.showPad(true);
            arrange();
        }));
        left.addView(row("저장·공유", app.pad.inUse(), v -> show(this::setups)));
        right.addView(heading("화면과 느낌"));
        right.addView(row("버튼 표시", app.pad.peek ? "칠 때만" : "항상", v -> {
            app.pad.peek = !app.pad.peek;
            app.pad.save();
            redo();
        }));
        right.addView(row("진하기·게임 크기", null, v -> {
            close();
            looks();
        }));
        boolean tall = app.prefs.getBoolean("tall", false);
        right.addView(row("화면 방향", tall ? "세로" : "가로", v -> {
            app.prefs.edit().putBoolean("tall", !tall).apply();
            app.applyWindow();
            redo();
        }));
        right.addView(row("진동", app.pad.haptics ? "켜짐" : "꺼짐", v -> {
            app.pad.haptics = !app.pad.haptics;
            app.pad.save();
            if (app.pad.haptics) {
                app.pad.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP); // from Android 15 on it returns true even if nothing moves
                if (Settings.System.getInt(app.getContentResolver(), Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 0) say("폰 설정에서 터치 진동이 꺼져 있어요");
            }
            redo();
        }));
        // Android asks for this one, and only the player can say yes
        right.addView(row("게임 중 알림", app.calm.on() ? "안 뜸" : "뜸", v -> {
            boolean on = !app.calm.on();
            if (on && !app.calm.allowed()) {
                sure("치는 동안 카톡 같은 알림이 화면에 안 뜨고 소리도 안 나요. 알림 목록에는 쌓이고, 전화와 알람은 그대로 와요.\n\n다음 화면에서 TTR Mobile을 허용하고 돌아오세요", app.calm::ask);
                return;
            }
            app.calm.want(on);
            app.calm.set(on);
            say(on ? "치는 동안 알림이 안 떠요. 전화와 알람은 그대로 와요" : "이제 알림이 떠요");
            redo();
        }));
        (wide ? left : both).addView(line());
        LinearLayout again = row("테트리오 새로고침", null, v -> sure("테트리오를 새로고침할까요?\n하던 판은 끝나요", () -> {
            close();
            app.reload();
        }));
        TextView sign = (TextView) again.getChildAt(0);
        sign.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_again, 0, 0, 0);
        sign.setCompoundDrawablePadding(px(6));
        left.addView(again);
        // The game goes on meanwhile; leaving stops it where it is
        left.addView(row("작은 창으로 두고 사이트 보기", null, v -> {
            app.aside();
            app.say("작은 창을 누르면 돌아와요. 끌어서 옮길 수 있어요");
        }));
        left.addView(row("← 사이트로 나가기", null, v -> app.leave()));
        if (wide) right.addView(line());
        // Loads the game anew by itself: a switch that waits for another button looks broken
        right.addView(row("광고 막기", app.plain() ? "켜짐" : "꺼짐", v -> sure("광고 막기를 " + (app.plain() ? "끌" : "켤") + "까요?\n테트리오를 새로고침해서 하던 판은 끝나요", () -> {
            app.prefs.edit().putBoolean("noads", !app.plain()).apply();
            close();
            app.reload();
        })));
        right.addView(row("문제 해결", null, v -> show(this::repairs)));
        if (wide) {
            // Seven rows, a heading and a line: a little lower each, so that all are seen at once
            int h = px(Math.max(40, Math.min(48, (over.getHeight() / dp - 78) / 7)));
            for (LinearLayout half : new LinearLayout[]{left, right})
                for (int i = 0; i < half.getChildCount(); i++) if (half.getChildAt(i) instanceof LinearLayout) half.getChildAt(i).setMinimumHeight(h);
        }
        return both;
    }

    private View line() {
        View line = new View(app);
        line.setBackgroundColor(0x22FFECD6);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, px(1));
        p.setMargins(px(14), px(4), px(14), px(4));
        line.setLayoutParams(p);
        return line;
    }

    private TextView heading(String s) {
        TextView t = text(s, 12, MUTED);
        t.setPadding(px(14), px(8), px(14), px(2));
        return t;
    }

    /** Asked once, when the game is opened for the first time. Without an answer it is the two thumbs. */
    void welcome() {
        if (shade != null || !app.playing()) return;
        show(() -> {
            LinearLayout list = list();
            TextView ask = text("어떻게 칠래요?", 17, TEXT);
            ask.setPadding(px(14), px(10), px(14), px(6));
            list.addView(ask);
            list.addView(row("양손 엄지", "폰을 들고", v -> chose(false)));
            list.addView(row("키보드처럼", "바닥에 놓고", v -> chose(true)));
            list.addView(heading("위쪽 ≡ 에서 언제든 바꿀 수 있어요"));
            return list;
        });
    }

    private void chose(boolean keyboard) {
        app.pad.setKeyboard(keyboard);
        close();
    }

    private View repairs() {
        LinearLayout list = list();
        list.addView(row("← 메뉴", null, v -> show(this::menu)));
        list.addView(row("터치 기록", "오입력 찾기", v -> show(this::touches)));
        int stood = app.stalls.all().size();
        list.addView(row("멈춤 기록", stood > 0 ? stood + "번" : "없음", v -> show(this::stalls)));
        list.addView(row("멈춤 원인 찾기", app.stalls.probe.on() ? "켜짐" : "꺼짐", v -> {
            boolean on = !app.stalls.probe.on();
            app.prefs.edit().putBoolean("probe", on).apply();
            if (on) app.stalls.probe.start();
            else app.stalls.probe.stop();
            say(on ? "멈출 때마다 이유까지 남겨요. 조금 느려질 수 있으니 찾고 나면 꺼 주세요" : "이제 이유는 안 남겨요");
            redo();
        }));
        list.addView(row("광고 기록", null, v -> show(this::adverts)));
        boolean sixty = app.prefs.getBoolean("sixty", false);
        list.addView(row("화면 주사율", sixty ? "60Hz" : app.hot ? "발열로 60Hz" : "최대", v -> {
            app.prefs.edit().putBoolean("sixty", !sixty).apply();
            app.applyWindow();
            redo();
        }));
        list.addView(row("테트리오 방문 통계", app.quiet() ? "막음" : "보냄", v -> {
            app.prefs.edit().putBoolean("quiet", !app.quiet()).apply();
            say("테트리오 새로고침을 누르면 바뀌어요");
            redo();
        }));
        return list;
    }

    private LinearLayout list() {
        LinearLayout list = new LinearLayout(app);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setMinimumWidth(px(320));
        list.setPadding(px(8), px(8), px(8), px(8));
        list.setClickable(true); // a miss between the rows does not close it
        return list;
    }

    private void show(Page p) {
        if (shade == null) {
            FrameLayout back = new FrameLayout(app);
            back.setBackgroundColor(0x99000000);
            back.setOnClickListener(v -> close());
            scroll = new ScrollView(app);
            scroll.setBackground(round(0xF51C1712, 24));
            scroll.setVerticalScrollBarEnabled(false);
            scroll.setVerticalFadingEdgeEnabled(true);
            scroll.setFadingEdgeLength(px(28));
            FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(0, -2, Gravity.CENTER);
            at.setMargins(px(12), px(12), px(12), px(12));
            back.addView(scroll, at);
            over.addView(back, new FrameLayout.LayoutParams(-1, -1));
            shade = back;
        }
        page = p;
        redo();
        scroll.scrollTo(0, 0);
    }

    /** Only the rows are exchanged: the place scrolled to stays. */
    private void redo() {
        scroll.removeAllViews();
        scroll.addView(page.build());
        scroll.getLayoutParams().width = Math.min(over.getWidth() - px(24), scroll.getChildAt(0).getMinimumWidth());
        scroll.requestLayout();
    }

    /** The screen has another shape now. */
    void turned() {
        if (shade != null) redo();
    }

    /** Closes whatever is open; false if nothing was. */
    boolean close() {
        if (step >= 0 || hands) {
            endFit(false);
            return true;
        }
        if (bar != null) {
            app.pad.save();
            app.pad.setEditing(false);
            shut();
            return true;
        }
        if (shade == null) return false;
        over.removeView(shade);
        shade = null;
        app.pad.reveal();
        return true;
    }

    // ---------------------------------------------------------------- kept arrangements

    AlertDialog dialog; // the last one opened

    private View setups() {
        PadView pad = app.pad;
        LinearLayout list = list();
        list.addView(row("← 메뉴", null, v -> show(this::menu)));
        List<String> names = pad.setups();
        list.addView(row("지금 배치 저장", "+", v -> {
            int n = 1;
            while (names.contains("배치 " + n)) n++;
            pad.save(); // before the keyboard comes, which makes the defaults smaller
            name("배치 " + n, pad::keep);
        }));
        if (pad.hasPrevious()) list.addView(row(pad.onlyPrevious() ? "저장 안 한 배치로 돌아가기" : "바꾸기 전으로 되돌리기", null, v -> {
            pad.previous();
            redo();
        }));
        for (int i = 0; i < names.size(); i++) {
            int at = i;
            String name = names.get(i);
            LinearLayout l = row(name, pad.isNow(i) ? "쓰는 중" : null, v -> {
                pad.use(at);
                close();
                say("배치를 바꿨어요: " + name);
            });
            l.setPadding(px(14), 0, 0, 0);
            TextView more = text("⋯", 20, MUTED);
            more.setGravity(Gravity.CENTER);
            more.setContentDescription(name + " 더보기");
            more.setBackground(ripple(0, 16));
            more.setOnClickListener(v -> choose(at, name));
            l.addView(more, new LinearLayout.LayoutParams(px(48), px(48)));
            list.addView(l);
        }
        list.addView(row("코드 붙여넣기", null, v -> {
            ClipData c = clipboard().getPrimaryClip();
            CharSequence t = c == null || c.getItemCount() == 0 ? null : c.getItemAt(0).coerceToText(app);
            if (t == null || !pad.paste(t.toString())) {
                say("복사해 둔 배치 코드가 없어요");
                return;
            }
            redo();
            int added = pad.setups().size() - 1;
            if (pad.isNow(added)) say("배치를 추가했어요. 지금 쓰는 것과 같아요");
            else sure("배치를 추가했어요: " + pad.setups().get(added) + "\n바로 쓸까요?", () -> pad.use(added));
        }));
        return list;
    }

    private ClipboardManager clipboard() {
        return (ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE);
    }

    private void say(String s) {
        app.say(s);
    }

    private void name(String at, Consumer<String> then) {
        EditText e = new EditText(app);
        e.setSingleLine();
        e.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_ACTION_DONE);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(20)});
        e.setText(at);
        e.selectAll();
        FrameLayout box = new FrameLayout(app);
        box.setPadding(px(20), 0, px(20), 0);
        box.addView(e);
        dialog = new AlertDialog.Builder(app)
            .setTitle("이름")
            .setView(box)
            .setNegativeButton("취소", null)
            .setPositiveButton("저장", (d, i) -> {
                then.accept(e.getText().toString());
                redo();
            })
            .show();
    }

    private void choose(int at, String name) {
        PadView pad = app.pad;
        dialog = new AlertDialog.Builder(app)
            .setTitle(name)
            .setItems(new String[]{"지금 배치로 덮어쓰기", "이름 바꾸기", "코드 복사", "친구에게 보내기", "지우기"}, (d, i) -> {
                if (i == 0) sure(name + "\n지금 배치로 덮어쓸까요?", () -> pad.replace(at));
                if (i == 1) name(name, to -> pad.rename(at, to));
                if (i == 2) {
                    clipboard().setPrimaryClip(ClipData.newPlainText("버튼 배치", pad.code(at)));
                    say("복사했어요. 메모장 같은 곳에 붙여 두세요");
                }
                if (i == 3) app.startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,
                    "TTR Mobile 버튼 배치: " + name + "\n이 글을 통째로 복사하고 앱에서 ≡ → 저장·공유 → 코드 붙여넣기\n\n" + pad.code(at)), null));
                if (i == 4) sure(name + "\n지울까요?", () -> pad.forget(at));
            })
            .show();
    }

    private void sure(String what, Runnable then) {
        dialog = new AlertDialog.Builder(app)
            .setMessage(what)
            .setNegativeButton("아니요", null)
            .setPositiveButton("네", (d, i) -> {
                then.run();
                if (shade != null) redo();
            })
            .show();
    }

    // ---------------------------------------------------------------- where advertisements come from

    private View adverts() {
        List<String> out = app.asked(true), in = app.asked(false);
        LinearLayout list = list();
        list.addView(row("← 문제 해결", null, v -> show(this::repairs)));
        TextView how = text("광고 막기 " + (app.plainNow() ? "켜짐" : "꺼짐") + " · 막은 곳 " + out.size() + " · 통과한 곳 " + in.size()
            + "\n광고가 보일 때 바로 복사해서 보내 주세요. 서버 이름만 들어 있어요", 13, ACCENT);
        how.setPadding(px(14), px(4), px(14), px(8));
        list.addView(how);
        list.addView(row("복사", null, v -> {
            PackageInfo web = WebView.getCurrentWebViewPackage();
            clipboard().setPrimaryClip(ClipData.newPlainText("광고 기록", "앱 " + BuildConfig.VERSION_NAME + " · 웹뷰 " + (web == null ? "?" : web.versionName)
                + " · 광고 막기 " + (app.plainNow() ? "켜짐" : "꺼짐") + "\n막음: " + String.join(", ", out) + "\n통과: " + String.join(", ", in)));
            say("복사했어요");
        }));
        for (List<String> some : List.of(out, in)) {
            if (some.isEmpty()) continue;
            list.addView(heading(some == out ? "막음" : "통과"));
            TextView t = text(String.join("\n", some), 12, MUTED);
            t.setPadding(px(14), px(2), px(14), px(6));
            list.addView(t);
        }
        return list;
    }

    // ---------------------------------------------------------------- where the fingers landed

    private View touches() {
        PadView pad = app.pad;
        Touches.Seen seen = app.touches.seen(pad);
        LinearLayout list = list();
        list.setMinimumWidth(px(pad.getWidth() > pad.getHeight() ? 560 : 320));
        list.addView(row("← 문제 해결", null, v -> show(this::repairs)));
        TextView sum = text(seen.n + seen.missed == 0 ? "치는 동안 누른 자리가 저절로 여기 남아요"
            : "누른 " + (seen.n + seen.missed) + "번 중 버튼 밖 " + seen.beside + "번(제일 가까운 키로 침), 아무 키도 안 눌린 것 " + seen.missed + "번", 13, ACCENT);
        sum.setPadding(px(14), px(4), px(14), px(8));
        list.addView(sum);
        String all = app.touches.text();
        if (!all.isEmpty()) {
            list.addView(row("파일로 보내기", null, v -> {
                SiteBridge file = new SiteBridge(app);
                String name = "touches-" + new java.text.SimpleDateFormat("MMdd-HHmm", java.util.Locale.ROOT).format(new java.util.Date()) + ".txt";
                byte[] b = Touches.file(all, app.stalls.all()).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                if (file.saveStart(name, "text/plain") && file.savePart(android.util.Base64.encodeToString(b, android.util.Base64.NO_WRAP)) && file.saveEnd(true)) {
                    say("다운로드 폴더의 TTR Mobile에 저장했어요");
                    file.share();
                } else say("저장하지 못했어요");
            }));
            list.addView(row("지우기", null, v -> sure("터치 기록을 모두 지울까요?", app.touches::clear)));
        }
        if (seen.at.isEmpty()) return list;
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.setMargins(px(14), px(6), px(14), px(6));
        list.addView(new Touches.Picture(app, pad, seen), p);
        list.addView(heading("흰 점: 버튼 안 · 주황: 버튼 밖 · 빨강: 안 눌림"));
        seen.sums.forEach((id, s) -> list.addView(row(pad.button(id).name + "  " + s.n + "번",
            "밖 " + Math.round(100f * s.beside / s.n) + "% " + drift(s.x, "←", "→") + drift(s.y, "↑", "↓"), null)));
        return list;
    }

    /** How far from the middle of the button the finger lands on average, in dp. */
    private static String drift(double v, String less, String more) {
        long n = Math.round(Math.abs(v));
        return n == 0 ? "" : " " + (v < 0 ? less : more) + n;
    }

    // ---------------------------------------------------------------- when the game stood still

    private View stalls() {
        List<org.json.JSONObject> all = app.stalls.all();
        LinearLayout list = list();
        list.addView(row("← 문제 해결", null, v -> show(this::repairs)));
        TextView sum = text(all.isEmpty() ? "치는 중에 0.4초 넘게 멈추면 여기 남아요" : app.stalls.summary(true), 13, ACCENT);
        sum.setPadding(px(14), px(4), px(14), px(8));
        list.addView(sum);
        if (!all.isEmpty()) {
            list.addView(row("복사", null, v -> {
                StringBuilder s = new StringBuilder(app.stalls.summary(false));
                for (org.json.JSONObject o : all) s.append('\n').append(Stalls.line(o, false));
                clipboard().setPrimaryClip(ClipData.newPlainText("멈춤 기록", s));
                say("복사했어요");
            }));
            list.addView(row("지우기", null, v -> sure("멈춤 기록을 모두 지울까요?", app.stalls::clear)));
        }
        for (int i = all.size() - 1; i >= Math.max(0, all.size() - 20); i--) {
            TextView t = text(Stalls.line(all.get(i), true), 12, MUTED);
            t.setPadding(px(14), px(4), px(14), px(4));
            list.addView(t);
        }
        return list;
    }

    // ---------------------------------------------------------------- fitting the buttons to the fingers

    // X turns the same way as ↑, so it is not asked for
    private static final String[][] FINGERS = {{"flip", "왼손 새끼"}, {"ccw", "왼손 약지"}, {"hold", "홀드 치는 손가락"},
        {"hard", "스페이스 치는 손가락"}, {"left", "오른손 검지"}, {"soft", "오른손 중지"}, {"right", "오른손 약지"}, {"cw", "위로 뻗은 오른손 중지"}};
    private int step = -1;
    private boolean hands; // both hands at once, before or instead of the steps

    private void fit() {
        if (!app.pad.keyboard) app.pad.setKeyboard(true);
        bar();
        hands = true;
        app.pad.placeHands();
        hands(0);
    }

    void hands(int fingers) {
        if (!hands) return;
        if (fingers < 0) {
            hands = false;
            shut();
            return;
        }
        // The buttons of the bar stay the same ones while fingers come and go
        if (bar.getChildCount() == 0) {
            for (int size : new int[]{16, 13}) {
                TextView t = text("", size, size == 16 ? ACCENT : MUTED);
                t.setGravity(Gravity.CENTER);
                t.setPadding(0, px(3), 0, px(3));
                bar.addView(t);
            }
            bar.addView(actions(
                chip("하나씩 하기", v -> {
                    hands = false;
                    app.pad.endFit(false);
                    app.pad.startFit();
                    step = 0;
                    ask();
                }),
                chip("취소", v -> endFit(false))));
        }
        ((TextView) bar.getChildAt(0)).setText(fingers == 0 ? "양손을 치는 자세로 올려 주세요" : fingers < 6 ? "손가락 " + fingers + "개, " + (6 - fingers) + "개 더 올려 주세요"
            : fingers > 9 ? "너무 많아요, 9개까지예요" : "그대로 잠깐만요");
        ((TextView) bar.getChildAt(1)).setText("왼손 2~4개 + 스페이스 칠 손가락 + 오른손 3개, 한꺼번에");
    }

    void fitted() {
        if (step < 0) return;
        if (++step < FINGERS.length) ask();
        else endFit(true);
    }

    private void ask() {
        PadView.Button b = app.pad.button(FINGERS[step][0]);
        app.pad.fit(b.id);
        bar.removeAllViews();
        TextView t = text((step + 1) + "/" + FINGERS.length + "  " + b.name + " (" + b.key.label + ")", 16, ACCENT);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, px(4), 0, 0);
        bar.addView(t);
        TextView how = text("양손을 치는 자세로 두고 " + FINGERS[step][1] + (FINGERS[step][1].endsWith("락") ? "으로" : "로") + " 톡 눌러 주세요", 13, MUTED);
        how.setGravity(Gravity.CENTER);
        how.setPadding(0, px(2), 0, px(6));
        bar.addView(how);
        bar.addView(actions(
            chip("안 씀", v -> fitted()),
            chip("취소", v -> endFit(false))));
    }

    private void endFit(boolean keep) {
        step = -1;
        hands = false;
        app.pad.endFit(keep);
        shut();
    }

    private void shut() {
        over.removeView(bar);
        bar = null;
        handle.setVisibility(View.VISIBLE);
    }

    // ---------------------------------------------------------------- arranging the buttons

    /** A bar at the top, with the rest of the screen free. */
    private void bar() {
        handle.setVisibility(View.GONE);
        bar = new LinearLayout(app);
        bar.setOrientation(LinearLayout.VERTICAL);
        bar.setPadding(px(8), px(6), px(8), px(6));
        bar.setBackground(round(0xF51C1712, 20));
        bar.setClickable(true);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(px(330), -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        p.topMargin = px(8);
        over.addView(bar, p);
    }

    private void looks() {
        bar();
        PadView pad = app.pad;
        bar.addView(stepper("버튼 진하기", Math.round(pad.opacity * 100) + "%", d -> {
            pad.opacity = Math.max(.15f, Math.min(1, pad.opacity + d * .1f));
            pad.save();
            pad.reveal();
            return Math.round(pad.opacity * 100) + "%";
        }));
        bar.addView(stepper("게임 화면 크기", app.zoomPercent() + "%", d -> {
            app.prefs.edit().putInt("zoom", Math.max(30, Math.min(120, app.zoomPercent() + d * 10))).apply();
            app.zoom();
            return app.zoomPercent() + "%";
        }));
        bar.addView(actions(chip("완료", v -> close())));
    }

    private void arrange() {
        bar();
        app.pad.setEditing(true);
    }

    void picked(PadView.Button b) {
        if (bar == null) return;
        picked = b;
        bar.removeAllViews();
        if (b == null) {
            TextView t = text("버튼을 끌어서 옮기고, 눌러서 고르세요", 14, MUTED);
            t.setGravity(Gravity.CENTER);
            t.setPadding(0, px(8), 0, px(4));
            bar.addView(t);
            bar.addView(stepper("전체 크기", String.valueOf(app.pad.size()), d -> {
                app.pad.scale(d);
                return String.valueOf(app.pad.size());
            }));
            bar.addView(actions(
                chip("기본 배치로", v -> sure("기본 배치로 바꿀까요?\n저장해 둔 배치는 그대로 있어요", app.pad::reset)),
                chip("완료", v -> close())));
            return;
        }
        bar.addView(stepper(b.name + " 크기", String.valueOf(Math.round(b.size)), d -> {
            app.pad.resize(b, d);
            return String.valueOf(Math.round(b.size));
        }));
        bar.addView(actions(
            chip("키: " + b.key.label, v -> chooseKey(b)),
            chip(b.on ? "숨기기" : "보이기", v -> {
                b.on = !b.on;
                changed();
            }),
            chip("완료", v -> close())));
    }

    private void changed() {
        app.pad.save();
        picked(picked);
    }

    private void chooseKey(PadView.Button b) {
        Keys[] all = Keys.values();
        String[] names = new String[all.length];
        for (int i = 0; i < all.length; i++) names[i] = all[i].label;
        new AlertDialog.Builder(app)
            .setTitle(b.name + " 버튼이 누를 키")
            .setSingleChoiceItems(names, b.key.ordinal(), (d, i) -> {
                b.key = all[i];
                d.dismiss();
                changed();
            })
            .show();
    }

    // ---------------------------------------------------------------- pieces

    /** Changes something by one step and says what it is then. */
    private interface Step {
        String by(int d);
    }

    private LinearLayout row(String name, String value, View.OnClickListener tap) {
        LinearLayout l = new LinearLayout(app);
        l.setGravity(Gravity.CENTER_VERTICAL);
        l.setPadding(px(14), 0, px(14), 0);
        l.setMinimumHeight(px(48));
        l.addView(text(name, 15, TEXT), new LinearLayout.LayoutParams(0, -2, 1));
        if (value != null) {
            TextView v = text(value, 15, ACCENT);
            v.setMaxWidth(px(120));
            v.setSingleLine();
            v.setEllipsize(TextUtils.TruncateAt.END);
            l.addView(v);
        }
        if (tap != null) {
            l.setBackground(ripple(0, 16));
            l.setOnClickListener(tap);
        }
        return l;
    }

    private LinearLayout stepper(String name, String value, Step step) {
        LinearLayout l = row(name, null, null);
        l.setPadding(px(14), 0, px(4), 0);
        TextView v = text(value, 15, ACCENT);
        v.setGravity(Gravity.CENTER);
        l.addView(small("−", x -> v.setText(step.by(-1))));
        l.addView(v, new LinearLayout.LayoutParams(px(52), -2));
        l.addView(small("+", x -> v.setText(step.by(1))));
        return l;
    }

    private TextView small(String s, View.OnClickListener tap) {
        TextView t = text(s, 20, TEXT);
        t.setGravity(Gravity.CENTER);
        t.setBackground(ripple(0x22FFECD6, 13));
        t.setOnClickListener(tap);
        t.setLayoutParams(new LinearLayout.LayoutParams(px(44), px(40)));
        return t;
    }

    private TextView chip(String s, View.OnClickListener tap) {
        TextView t = text(s, 14, TEXT);
        t.setGravity(Gravity.CENTER);
        t.setBackground(ripple(0x22FFECD6, 14));
        t.setOnClickListener(tap);
        return t;
    }

    private LinearLayout actions(View... all) {
        LinearLayout l = new LinearLayout(app);
        for (View v : all) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, px(42), 1);
            p.setMargins(px(3), px(3), px(3), px(3));
            l.addView(v, p);
        }
        return l;
    }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(app);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    private GradientDrawable round(int color, int r) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(r * dp);
        return g;
    }

    private RippleDrawable ripple(int color, int r) {
        return new RippleDrawable(ColorStateList.valueOf(0x44FF9A3C), round(color, r), round(-1, r));
    }

    private int px(float v) {
        return Math.round(v * dp);
    }
}
