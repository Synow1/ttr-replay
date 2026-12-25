#!/bin/bash
# Runs the app's tests on the connected phone or emulator; pictures go to shots/
P=io.github.synow1.ttrmobile.debug
./gradlew --console=plain -q installDebug installDebugAndroidTest || exit 1
# The emulator's own launcher or its first-time setup sometimes hangs, and the "not responding" window then lies over the app and takes its touches
# (hide_error_dialogs did not keep it away): neither runs, no window. This app failing still fails the tests.
case "$(adb shell getprop ro.kernel.qemu)$(adb shell getprop ro.boot.qemu)" in *1*) for a in apps.nexuslauncher googlesdksetup; do adb shell pm disable-user --user 0 com.google.android.$a; done ;; esac
adb logcat -c
adb shell settings put secure immersive_mode_confirmations confirmed # its first-time notice would cover the game
adb shell am instrument -w ${REAL:+-e real 1} ${ONLY:+-e class "io.github.synow1.ttrmobile.AppTest#$ONLY"} $P.test/androidx.test.runner.AndroidJUnitRunner | tee out.txt
adb logcat -d -s TTRTEST:I AndroidRuntime:E chromium:E | tail -60
rm -rf shots && adb pull /sdcard/Android/data/$P/files shots
grep -q "^OK (" out.txt
