package io.github.synow1.ttrmobile;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** The ≡ over the game: its menu, and the bar for arranging the buttons. */
final class GameMenu {
    private static final int TEXT = 0xFFFFFFFF, MUTED = 0xFFB3A697, ACCENT = 0xFFFF9A3C;
    private final MainActivity app;
    private final FrameLayout over;
    private final float dp;
    private final LinearLayout handle; // stays on top of the game
    private final TextView toggle;
    private View shade; // behind the open menu
    private LinearLayout bar; // while arranging
    private PadView.Button picked;

    GameMenu(MainActivity app, FrameLayout over) {
        this.app = app;
        this.over = over;
        dp = app.getResources().getDisplayMetrics().density;
        handle = new LinearLayout(app);
        handle.setBackground(round(0xCC1C1712, 14));
        handle.setAlpha(.8f);
        TextView open = text("≡", 22, TEXT);
        open.setGravity(Gravity.CENTER);
        open.setContentDescription("메뉴");
        open.setBackground(ripple(0, 14));
        open.setOnClickListener(v -> open());
        handle.addView(open, new LinearLayout.LayoutParams(px(48), px(36)));
        // TETR.IO's own menus lie under the buttons, so hiding them is one tap
        toggle = text("", 12, TEXT);
        toggle.setGravity(Gravity.CENTER);
        toggle.setBackground(ripple(0, 14));
        toggle.setOnClickListener(v -> {
            if (app.watching) app.leave();
            else app.showPad(app.pad.getVisibility() != View.VISIBLE);
        });
        handle.addView(toggle, new LinearLayout.LayoutParams(px(72), px(36)));
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        p.topMargin = px(4);
        over.addView(handle, p);
    }

    /** Over a replay there is only the way out; it is faint so that it does not cover the names. */
    void watching(boolean on) {
        handle.getChildAt(0).setVisibility(on ? View.GONE : View.VISIBLE);
        handle.setAlpha(on ? .5f : .8f);
    }

    void padShown(boolean on) {
        if (app.watching) {
            toggle.setText("← 나가기");
            toggle.setTextColor(TEXT);
            return;
        }
        toggle.setText(on ? "버튼 숨기기" : "버튼 보이기");
        toggle.setTextColor(on ? TEXT : ACCENT);
    }

    // ---------------------------------------------------------------- menu

    void open() {
        if (shade != null) return;
        app.pad.releaseAll();
        LinearLayout list = list();
        list.addView(row("사이트로 돌아가기", null, v -> app.leave()));
        boolean on = app.pad.getVisibility() == View.VISIBLE;
        list.addView(row("버튼 배치 바꾸기", null, v -> {
            close();
            app.showPad(true);
            arrange();
        }));
        list.addView(row("손가락에 맞추기", null, v -> {
            close();
            app.showPad(true);
            fit();
        }));
        int kept = app.pad.setups().size();
        list.addView(row("키 세팅 저장·불러오기", kept > 0 ? kept + "개" : null, v -> setups()));
        list.addView(row("버튼 모양", app.pad.keyboard ? "키보드" : "엄지 두 개", v -> {
            app.pad.setKeyboard(!app.pad.keyboard);
            redo();
        }));
        list.addView(row("터치 버튼", on ? "보임" : "숨김", v -> {
            app.showPad(!on);
            redo();
        }));
        list.addView(row("버튼 표시", app.pad.peek ? "칠 때만 잠깐" : "항상", v -> {
            app.pad.peek = !app.pad.peek;
            app.pad.save();
            redo();
        }));
        list.addView(stepper("버튼 진하기", Math.round(app.pad.opacity * 100) + "%", d -> {
            app.pad.opacity = Math.max(.15f, Math.min(1, app.pad.opacity + d * .1f));
            app.pad.save();
            redo();
        }));
        list.addView(stepper("게임 화면 크기", app.zoomPercent() + "%", d -> {
            app.prefs.edit().putInt("zoom", Math.max(30, Math.min(120, app.zoomPercent() + d * 10))).apply();
            app.zoom();
            redo();
        }));
        boolean tall = app.prefs.getBoolean("tall", false);
        list.addView(row("화면 방향", tall ? "세로" : "가로", v -> {
            app.prefs.edit().putBoolean("tall", !tall).apply();
            app.applyWindow();
            redo();
        }));
        list.addView(row("진동", app.pad.haptics ? "켜짐" : "꺼짐", v -> {
            app.pad.haptics = !app.pad.haptics;
            app.pad.save();
            redo();
        }));
        list.addView(row("테트리오 방문 통계", app.quiet() ? "막음" : "보냄", v -> {
            app.prefs.edit().putBoolean("quiet", !app.quiet()).apply();
            app.say("테트리오 새로고침을 누르면 바뀌어요");
            redo();
        }));
        int stood = app.stalls.all().size();
        list.addView(row("멈춤 기록", stood > 0 ? stood + "번" : "없음", v -> stalls()));
        list.addView(row("테트리오 새로고침", null, v -> {
            close();
            app.reload();
        }));
        show(list);
    }

    private LinearLayout list() {
        LinearLayout list = new LinearLayout(app);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(px(8), px(8), px(8), px(8));
        list.setBackground(round(0xF51C1712, 24));
        list.setClickable(true); // a miss between the rows does not close it
        return list;
    }

    private void show(LinearLayout list) {
        ScrollView scroll = new ScrollView(app);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.addView(list);
        FrameLayout back = new FrameLayout(app);
        back.setBackgroundColor(0x99000000);
        back.setOnClickListener(v -> close());
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(px(320), -2, Gravity.CENTER);
        p.setMargins(px(12), px(12), px(12), px(12));
        back.addView(scroll, p);
        over.addView(back, new FrameLayout.LayoutParams(-1, -1));
        shade = back;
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
            over.removeView(bar);
            bar = null;
            handle.setVisibility(View.VISIBLE);
            return true;
        }
        if (shade == null) return false;
        over.removeView(shade);
        shade = null;
        app.pad.reveal();
        return true;
    }

    private void redo() {
        over.removeView(shade);
        shade = null;
        open();
    }

    // ---------------------------------------------------------------- kept arrangements

    AlertDialog dialog; // the last one opened

    private void setups() {
        over.removeView(shade);
        shade = null;
        PadView pad = app.pad;
        LinearLayout list = list();
        list.addView(row("← 메뉴", null, v -> redo()));
        list.addView(row("지금 세팅 저장", "+", v -> name()));
        if (pad.hasPrevious()) list.addView(row("바꾸기 전으로 되돌리기", null, v -> {
            pad.previous();
            setups();
        }));
        java.util.List<String> names = pad.setups();
        for (int i = 0; i < names.size(); i++) {
            int at = i;
            list.addView(row(names.get(i), pad.isNow(i) ? "쓰는 중" : "", v -> choose(at, names.get(at))));
        }
        list.addView(row("코드 붙여넣기", null, v -> {
            ClipData c = clipboard().getPrimaryClip();
            CharSequence t = c == null || c.getItemCount() == 0 ? null : c.getItemAt(0).coerceToText(app);
            say(t != null && pad.paste(t.toString()) ? "세팅을 추가했어요" : "복사해 둔 세팅 코드가 없어요");
            setups();
        }));
        show(list);
    }

    private ClipboardManager clipboard() {
        return (ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE);
    }

    private void say(String s) {
        Toast.makeText(app, s, Toast.LENGTH_SHORT).show();
    }

    private void name() {
        EditText e = new EditText(app);
        e.setSingleLine();
        e.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_ACTION_DONE);
        e.setText("세팅 " + (app.pad.setups().size() + 1));
        e.selectAll();
        dialog = new AlertDialog.Builder(app)
            .setTitle("이름")
            .setView(e)
            .setNegativeButton("취소", null)
            .setPositiveButton("저장", (d, i) -> {
                app.pad.keep(e.getText().toString());
                setups();
            })
            .show();
    }

    private void choose(int at, String name) {
        dialog = new AlertDialog.Builder(app)
            .setTitle(name)
            .setItems(new String[]{"불러오기", "지금 세팅으로 덮어쓰기", "코드 복사 (앱을 지워도 남게)", "지우기"}, (d, i) -> {
                if (i == 0) app.pad.use(at);
                if (i == 1) sure("'" + name + "'을(를) 지금 세팅으로 덮어쓸까요?", () -> app.pad.replace(at));
                if (i == 2) {
                    clipboard().setPrimaryClip(ClipData.newPlainText("키 세팅", app.pad.code(at)));
                    say("복사했어요. 메모장에 붙여두세요");
                }
                if (i == 3) sure("'" + name + "'을(를) 지울까요?", () -> app.pad.forget(at));
                setups();
            })
            .show();
    }

    private void sure(String what, Runnable then) {
        dialog = new AlertDialog.Builder(app)
            .setMessage(what)
            .setNegativeButton("취소", null)
            .setPositiveButton("네", (d, i) -> {
                then.run();
                setups();
            })
            .show();
    }

    // ---------------------------------------------------------------- when the game stood still

    private void stalls() {
        over.removeView(shade);
        shade = null;
        java.util.List<org.json.JSONObject> all = app.stalls.all();
        LinearLayout list = list();
        list.addView(row("← 메뉴", null, v -> redo()));
        TextView sum = text(all.isEmpty() ? "치는 중에 0.4초 넘게 멈추면 여기 남아요" : app.stalls.summary(), 13, ACCENT);
        sum.setPadding(px(14), px(4), px(14), px(8));
        list.addView(sum);
        if (!all.isEmpty()) {
            list.addView(row("복사", null, v -> {
                StringBuilder s = new StringBuilder(app.stalls.summary());
                for (org.json.JSONObject o : all) s.append('\n').append(Stalls.line(o));
                clipboard().setPrimaryClip(ClipData.newPlainText("멈춤 기록", s));
                say("복사했어요");
            }));
            list.addView(row("지우기", null, v -> {
                app.stalls.clear();
                stalls();
            }));
        }
        for (int i = all.size() - 1; i >= Math.max(0, all.size() - 20); i--) {
            TextView t = text(Stalls.line(all.get(i)), 12, MUTED);
            t.setPadding(px(14), px(4), px(14), px(4));
            list.addView(t);
        }
        show(list);
    }

    // ---------------------------------------------------------------- fitting the buttons to the fingers

    // X turns the same way as ↑, so it is not asked for
    private static final String[][] FINGERS = {{"flip", "왼손 새끼"}, {"ccw", "왼손 약지"}, {"hold", "왼손 검지"},
        {"hard", "엄지"}, {"left", "오른손 검지"}, {"soft", "오른손 중지"}, {"right", "오른손 약지"}, {"cw", "오른손 중지"}};
    private int step = -1;
    private boolean hands; // both hands at once, before or instead of the steps

    private void fit() {
        if (!app.pad.keyboard) app.pad.setKeyboard(true);
        handle.setVisibility(View.GONE);
        bar = new LinearLayout(app);
        bar.setOrientation(LinearLayout.VERTICAL);
        bar.setPadding(px(10), px(6), px(10), px(6));
        bar.setBackground(round(0xF51C1712, 20));
        bar.setClickable(true);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(px(300), -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        p.topMargin = px(8);
        over.addView(bar, p);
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
        ((TextView) bar.getChildAt(0)).setText(fingers == 0 ? "양손을 치는 자세로 올려놔" : fingers < 6 ? "손가락 " + fingers + "개, " + (6 - fingers) + "개 더" : fingers > 9 ? "너무 많아, 9개까지" : "그대로 잠깐만");
        ((TextView) bar.getChildAt(1)).setText("왼손 2~4개 + 엄지 + 오른손 3개, 한꺼번에");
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
        TextView how = text("양손을 치는 자세로 두고 " + FINGERS[step][1] + "로 톡", 13, MUTED);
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

    private void arrange() {
        handle.setVisibility(View.GONE);
        bar = new LinearLayout(app);
        bar.setOrientation(LinearLayout.VERTICAL);
        bar.setPadding(px(8), px(6), px(8), px(6));
        bar.setBackground(round(0xF51C1712, 20));
        bar.setClickable(true);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(px(330), -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        p.topMargin = px(8);
        over.addView(bar, p);
        app.pad.setEditing(true);
        picked(null);
    }

    void picked(PadView.Button b) {
        if (bar == null) return;
        picked = b;
        bar.removeAllViews();
        if (b == null) {
            TextView t = text("버튼을 끌어서 옮기고, 눌러서 고르세요", 14, MUTED);
            t.setGravity(Gravity.CENTER);
            t.setPadding(0, px(10), 0, px(10));
            bar.addView(t);
            bar.addView(actions(
                chip("처음 배치로", v -> app.pad.reset()),
                chip("완료", v -> close())));
            return;
        }
        LinearLayout head = stepper(b.name + " 크기", String.valueOf(Math.round(b.size)), d -> {
            b.size = Math.max(36, Math.min(130, b.size + d * 6));
            changed();
        });
        bar.addView(head);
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

    private interface Step {
        void by(int d);
    }

    private LinearLayout row(String name, String value, View.OnClickListener tap) {
        LinearLayout l = new LinearLayout(app);
        l.setGravity(Gravity.CENTER_VERTICAL);
        l.setPadding(px(14), 0, px(14), 0);
        l.setMinimumHeight(px(48));
        l.addView(text(name, 15, TEXT), new LinearLayout.LayoutParams(0, -2, 1));
        if (value != null) l.addView(text(value, 15, ACCENT));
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
        l.addView(small("−", x -> step.by(-1)));
        l.addView(v, new LinearLayout.LayoutParams(px(52), -2));
        l.addView(small("+", x -> step.by(1)));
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
