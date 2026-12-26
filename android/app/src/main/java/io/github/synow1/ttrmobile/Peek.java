package io.github.synow1.ttrmobile;

import android.annotation.SuppressLint;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * The game as a small window over the site, to look around while it searches for an opponent. It goes on as if it had the
 * whole screen: its view keeps its size and is only drawn smaller, so the page notices nothing. A tap brings it back.
 */
final class Peek {
    boolean on;
    private final MainActivity app;
    private final FrameLayout root;
    private final FrameLayout frame; // lies over the small game and takes the fingers
    private final float dp;
    private View play;
    private int w, h; // the part of the game shown, at its own size

    @SuppressLint("ClickableViewAccessibility")
    Peek(MainActivity app, FrameLayout root) {
        this.app = app;
        this.root = root;
        dp = app.getResources().getDisplayMetrics().density;
        frame = new FrameLayout(app);
        frame.setContentDescription("게임으로 돌아가기");
        GradientDrawable line = new GradientDrawable();
        line.setStroke(Math.round(2 * dp), 0xFFFF9A3C);
        frame.setForeground(line);
        TextView shut = new TextView(app);
        shut.setText("✕");
        shut.setTextColor(0xFFFFFFFF);
        shut.setTextSize(14);
        shut.setGravity(Gravity.CENTER);
        shut.setBackgroundColor(0xB0000000);
        shut.setContentDescription("작은 창 닫기");
        shut.setOnClickListener(v -> app.leave());
        frame.addView(shut, new FrameLayout.LayoutParams(Math.round(34 * dp), Math.round(34 * dp), Gravity.TOP | Gravity.END));
        int slop = ViewConfiguration.get(app).getScaledTouchSlop();
        frame.setOnTouchListener(new View.OnTouchListener() {
            private float x, y, fromX, fromY;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        x = e.getRawX();
                        y = e.getRawY();
                        fromX = frame.getTranslationX();
                        fromY = frame.getTranslationY();
                        moved = false;
                        break;
                    case MotionEvent.ACTION_MOVE:
                        moved |= Math.hypot(e.getRawX() - x, e.getRawY() - y) > slop;
                        if (moved) app.prefs.edit().putFloat("peekX", part(fromX + e.getRawX() - x, roomX())).putFloat("peekY", part(fromY + e.getRawY() - y, roomY())).apply();
                        if (moved) put();
                        break;
                    case MotionEvent.ACTION_UP:
                        if (!moved) app.play(null);
                        break;
                    default:
                }
                return true;
            }
        });
        // The phone was turned, or the keyboard came up
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> put());
    }

    private static float part(float at, float room) {
        return room <= 0 ? 0 : Math.max(0, Math.min(1, at / room));
    }

    private float scale() {
        float wide = Math.max(170 * dp, Math.min(280 * dp, root.getWidth() * .48f));
        return Math.min(wide / w, root.getHeight() * .38f / h);
    }

    /** How far it can go to the right and down. */
    private float roomX() {
        return root.getWidth() - root.getPaddingLeft() - root.getPaddingRight() - w * scale();
    }

    private float roomY() {
        return root.getHeight() - root.getPaddingTop() - root.getPaddingBottom() - h * scale();
    }

    void show(View play, int w, int h) {
        this.play = play;
        this.w = w;
        this.h = h;
        on = true;
        play.setLayoutParams(new FrameLayout.LayoutParams(play.getWidth(), play.getHeight(), Gravity.TOP | Gravity.LEFT));
        play.setClipBounds(new Rect(0, 0, w, h));
        play.setPivotX(0);
        play.setPivotY(0);
        root.addView(frame, new FrameLayout.LayoutParams(1, 1, Gravity.TOP | Gravity.LEFT));
        put();
    }

    /** Where it was left last; at first at the right, above the site's own bar. */
    private void put() {
        if (!on || root.getWidth() == 0) return;
        float s = scale(), x = Math.max(0, roomX()) * app.prefs.getFloat("peekX", .97f), y = Math.max(0, roomY()) * app.prefs.getFloat("peekY", .84f);
        play.setScaleX(s);
        play.setScaleY(s);
        for (View v : new View[]{play, frame}) {
            v.setTranslationX(x);
            v.setTranslationY(y);
        }
        int fw = Math.round(w * s), fh = Math.round(h * s);
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) frame.getLayoutParams();
        if (p.width == fw && p.height == fh) return;
        p.width = fw;
        p.height = fh;
        frame.post(frame::requestLayout); // may be in the middle of a layout
    }

    void hide() {
        if (!on) return;
        on = false;
        root.removeView(frame);
        play.setLayoutParams(new FrameLayout.LayoutParams(-1, -1));
        play.setClipBounds(null);
        play.setScaleX(1);
        play.setScaleY(1);
        play.setTranslationX(0);
        play.setTranslationY(0);
    }
}
