# Memento on Android

One-time setup, about 5 minutes. You need: your phone (64-bit ARM, nearly all phones today), your Memento's address, email and password.

*Heads-up:* Google is blocking apps from developers it hasn't verified (some countries since September 2026, everywhere in 2027), and Memento and Obtainium are among them. Once it reaches you, first do Google's one-time steps: [Allow app installs from unverified developers](https://support.google.com/android/answer/17588095) (Developer options → Allow apps from unverified developers, a 24-hour wait, then keep it on indefinitely).

*Install*
1. Download Obtainium from github.com/ImranR98/Obtainium (Releases → app-arm64-v8a-release.apk) and open it. Allow your browser to install apps when asked.
2. In Obtainium, tap Add App:
   • App source URL: https://github.com/rajatmaheshwari2512/memento
   • Filter APKs by regular expression: `^memento-v.*\.apk$` (leave "Filter release titles" empty)
   • Tap Add. "Version detection" being off is expected.
3. Tap Install, and allow Obtainium to install apps.
4. Open Memento: your Memento's address, email and password.
5. Turn on Backup, and set Backup quality to Storage saver.

*Automatic updates*
6. Obtainium → Settings: turn on background update checks and background updates.
7. Settings → Apps → Obtainium → Battery → Unrestricted.

New releases then install on their own. If one doesn't, Obtainium shows a notification: tap it to install.
