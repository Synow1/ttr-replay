#!/bin/bash
# Runs the app's tests on the connected phone or emulator; pictures go to shots/
P=io.github.synow1.ttrmobile.debug
./gradlew --console=plain -q installDebug installDebugAndroidTest || exit 1
# The emulator's own launcher sometimes hangs, and its "not responding" window then lies over the app. This app failing still fails the tests.
adb shell settings put global hide_error_dialogs 1
adb logcat -c
adb shell settings put secure immersive_mode_confirmations confirmed # its first-time notice would cover the game
adb shell am instrument -w ${REAL:+-e real 1} $P.test/androidx.test.runner.AndroidJUnitRunner | tee out.txt
adb logcat -d -s TTRTEST:I AndroidRuntime:E chromium:E | tail -60
rm -rf shots && adb pull /sdcard/Android/data/$P/files shots
grep -q "^OK (" out.txt
