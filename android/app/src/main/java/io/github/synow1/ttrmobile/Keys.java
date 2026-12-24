package io.github.synow1.ttrmobile;

import android.view.KeyEvent;

/** Keys a button can press. The scan code is what a page sees as KeyboardEvent.code. */
enum Keys {
    LEFT("←", KeyEvent.KEYCODE_DPAD_LEFT, 105),
    RIGHT("→", KeyEvent.KEYCODE_DPAD_RIGHT, 106),
    UP("↑", KeyEvent.KEYCODE_DPAD_UP, 103),
    DOWN("↓", KeyEvent.KEYCODE_DPAD_DOWN, 108),
    SPACE("Space", KeyEvent.KEYCODE_SPACE, 57),
    SHIFT("Shift", KeyEvent.KEYCODE_SHIFT_LEFT, 42),
    CTRL("Ctrl", KeyEvent.KEYCODE_CTRL_LEFT, 29),
    ENTER("Enter", KeyEvent.KEYCODE_ENTER, 28),
    ESC("Esc", KeyEvent.KEYCODE_ESCAPE, 1),
    TAB("Tab", KeyEvent.KEYCODE_TAB, 15),
    A("A", KeyEvent.KEYCODE_A, 30), B("B", KeyEvent.KEYCODE_B, 48), C("C", KeyEvent.KEYCODE_C, 46),
    D("D", KeyEvent.KEYCODE_D, 32), E("E", KeyEvent.KEYCODE_E, 18), F("F", KeyEvent.KEYCODE_F, 33),
    G("G", KeyEvent.KEYCODE_G, 34), H("H", KeyEvent.KEYCODE_H, 35), I("I", KeyEvent.KEYCODE_I, 23),
    J("J", KeyEvent.KEYCODE_J, 36), K("K", KeyEvent.KEYCODE_K, 37), L("L", KeyEvent.KEYCODE_L, 38),
    M("M", KeyEvent.KEYCODE_M, 50), N("N", KeyEvent.KEYCODE_N, 49), O("O", KeyEvent.KEYCODE_O, 24),
    P("P", KeyEvent.KEYCODE_P, 25), Q("Q", KeyEvent.KEYCODE_Q, 16), R("R", KeyEvent.KEYCODE_R, 19),
    S("S", KeyEvent.KEYCODE_S, 31), T("T", KeyEvent.KEYCODE_T, 20), U("U", KeyEvent.KEYCODE_U, 22),
    V("V", KeyEvent.KEYCODE_V, 47), W("W", KeyEvent.KEYCODE_W, 17), X("X", KeyEvent.KEYCODE_X, 45),
    Y("Y", KeyEvent.KEYCODE_Y, 21), Z("Z", KeyEvent.KEYCODE_Z, 44);

    final String label;
    final int code;
    final int scan;

    Keys(String label, int code, int scan) {
        this.label = label;
        this.code = code;
        this.scan = scan;
    }
}
