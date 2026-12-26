# Memento on iPhone

One-time setup, about 20 minutes. You need: your iPhone (iOS 17 or later) on Wi-Fi, your Apple ID (a free one works), and your Memento's address, email and password. Below iOS 27 you also need a computer (Mac, Windows or Linux) and a cable, once.

*Heads-up:* since December 2026 Apple turns down sign-ins from SideStore and iloader (error -29004), so these steps use [siboot](https://github.com/FrizzleM/siboot), which gets past it.

*Pairing (once)*
1. iOS 27 or later: install WireGuard from the App Store. In Safari, open https://sideinstaller.net/assets/Loopback.conf and save it to Files. In WireGuard: + → Create from file or archive → pick it. Turn Loopback on.
2. Below iOS 27, on a computer: download idevice_pair from github.com/jkcoxson/idevice_pair (Releases; on Windows, install iTunes first) and open it. Plug in your iPhone, unlock it, tap Trust. In idevice_pair: your iPhone → under Pairing file pick Lockdown → Create (it may say Load) → Save to file… Send the file to your iPhone and save it in Files.

*Install*
3. Install a-Shell mini from the App Store. Open it, paste this and press Return. Tap Allow when it asks about the local network.
   curl -fsSL https://raw.githubusercontent.com/FrizzleM/siboot/main/ashell/install.sh | sh
4. Below iOS 27: on the page that opens (siboot), tap Import a pairing file and pick the file from step 2.
5. Install tab → Custom → paste the link to the .ipa in the latest release (github.com/rajatmaheshwari2512/memento/releases/latest: long-press memento-v….ipa → Copy Link) → Install.
   • iOS 27 or later, the first time: tap Start pairing, open Settings → Privacy & Security → Developer Mode (turn it on if it's off; the phone restarts), tap Pair with siboot at the bottom, and enter your passcode and the 6-digit code.
   • Then sign in with your Apple ID and enter the code Apple sends. Keep a-Shell open until it's done.
6. Settings → General → VPN & Device Management → your Apple ID → Trust.
7. Below iOS 27: Settings → Privacy & Security → Developer Mode → On. It shows up only after step 5. The phone restarts; tap Turn On after.
8. Open Memento: your Memento's address, email and password.
9. Turn on Backup, and set Backup quality to Storage saver.

*Automatic renewal (otherwise Memento stops opening after 7 days)*
10. Shortcuts → + → add these actions, name it Renew Memento, and run it once (it should say Refreshed):
    • Only with Loopback (iOS 27 or later, or the fallback below): Set VPN → Connect, Loopback; then Wait → 3 seconds
    • a-Shell mini's Execute Command: siboot refresh. Under Show More, turn on Open the app to execute the commands?
11. Shortcuts → Automation → + → Time of Day → a time you're usually on Wi-Fi (e.g. 9:00 PM), Daily, Run Immediately → Run Shortcut → Renew Memento.

*Updates*
- Copy the new release's .ipa link and do step 5 again.

*If something goes wrong*
- A renewal asks you to sign in: open a-Shell mini, type siboot, then My apps → Refresh, and sign in.
- Below iOS 27, siboot can't connect to your iPhone: check Wi-Fi is on and try again. Still stuck? Use Loopback (iOS 17.4 or later): in idevice_pair pick Remote pairing instead of Lockdown and keep the iPhone unlocked until it's done, set up WireGuard as in step 1, import the new file (step 4), and add the Set VPN and Wait actions to your shortcut (step 10).
- After erasing the iPhone or resetting its trusted computers: make a new pairing file and import it again.
