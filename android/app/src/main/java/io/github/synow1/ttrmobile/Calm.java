package io.github.synow1.ttrmobile;

import android.app.AutomaticZenRule;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.Condition;
import android.service.notification.ZenPolicy;

/**
 * Messages do not pop up over the game: a Do Not Disturb rule of the app's own that holds only while it is played.
 * They wait in the notification list. Calls, alarms and the game's sound come as always. Off until the player wants it,
 * for Android asks for a permission. The player's own Do Not Disturb is not touched.
 */
final class Calm {
    private final MainActivity app;
    private final NotificationManager all;
    private final Uri playing;
    private boolean asked; // sent to the settings, to go on once back
    private Boolean now; // what Android was told last

    Calm(MainActivity app) {
        this.app = app;
        all = app.getSystemService(NotificationManager.class);
        playing = new Uri.Builder().scheme(Condition.SCHEME).authority(app.getPackageName()).appendPath("play").build();
        // The rule would outlive the app if that broke down in the middle of a game
        set(false);
        Thread.UncaughtExceptionHandler then = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            now = null;
            set(false);
            if (then != null) then.uncaughtException(t, e);
        });
    }

    boolean allowed() {
        return all.isNotificationPolicyAccessGranted();
    }

    boolean on() {
        return app.prefs.getBoolean("calm", false) && allowed();
    }

    void want(boolean on) {
        app.prefs.edit().putBoolean("calm", on).apply();
        now = null;
    }

    void set(boolean on) {
        on &= on();
        if (now != null && now == on) return;
        now = on;
        if (!allowed()) return;
        try {
            String id = null;
            for (String s : all.getAutomaticZenRules().keySet()) id = s;
            if (id == null && on) id = all.addAutomaticZenRule(rule());
            if (id == null) return;
            if (!on() && !on) all.removeAutomaticZenRule(id);
            else all.setAutomaticZenRuleState(id, new Condition(playing, "TTR Mobile", on ? Condition.STATE_TRUE : Condition.STATE_FALSE));
        } catch (RuntimeException e) { // a phone that has it otherwise: then they pop up as before
            android.util.Log.w("TTR", e);
        }
    }

    private AutomaticZenRule rule() {
        ZenPolicy.Builder p = new ZenPolicy.Builder()
            .allowCalls(ZenPolicy.PEOPLE_TYPE_ANYONE).allowRepeatCallers(true).allowAlarms(true).allowMedia(true).allowSystem(true)
            .allowMessages(ZenPolicy.PEOPLE_TYPE_NONE).allowEvents(false).allowReminders(false)
            .showPeeking(false).showInNotificationList(true).showStatusBarIcons(true).showBadges(true);
        if (Build.VERSION.SDK_INT >= 30) p.allowConversations(ZenPolicy.CONVERSATION_SENDERS_NONE);
        return new AutomaticZenRule("TTR Mobile 치는 동안", null, new ComponentName(app, MainActivity.class), playing, p.build(),
            NotificationManager.INTERRUPTION_FILTER_PRIORITY, true);
    }

    /** To the place in the settings where it is allowed. */
    void ask() {
        asked = true;
        try {
            app.startActivity(new Intent("android.settings.NOTIFICATION_POLICY_ACCESS_DETAIL_SETTINGS", Uri.parse("package:" + app.getPackageName())));
        } catch (ActivityNotFoundException | SecurityException e) {
            app.startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
        }
    }

    /** Back from the settings: on only if it was allowed. */
    void resumed() {
        if (!asked) return;
        asked = false;
        if (allowed()) want(true);
        app.say(allowed() ? "치는 동안 알림이 안 떠요. 전화와 알람은 그대로 와요" : "허용하지 않아서 알림이 그대로 떠요");
    }
}
