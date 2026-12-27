# Memento on iPhone

One-time setup, about 30 minutes. You need: your iPhone (iOS 17.4 or later) on Wi-Fi, your Apple ID (a free one works), and your Memento's address, email and password. You also need a computer (Mac, Windows or Linux) and a cable, once, unless your iPhone is on iOS 27 or later.

*Heads-up:* since December 2026 Apple turns down SideStore's sign-in (error -29004), so Memento is installed and renewed by [SideInstaller](https://github.com/FrizzleM/SideInstaller), which gets past it. [iloader](https://github.com/nab138/iloader) 2.4.8 or later puts it on your iPhone from a computer, and [siboot](https://github.com/FrizzleM/siboot) does it without one on iOS 27.

*Loopback (iOS 26.4 or later)*
1. Install WireGuard from the App Store. In Safari, open https://sideinstaller.net/assets/Loopback.conf and save it to Files. In WireGuard: + → Create from file or archive → pick it. Turn Loopback on.

*Install SideInstaller with a computer*
2. Download iloader from github.com/nab138/iloader (Releases; on Windows, install iTunes first) and open it. In its Settings, click Reset Anisette State. Then sign in with your Apple ID and the code Apple sends.
3. Download https://github.com/FrizzleM/SideInstaller/releases/latest/download/SideInstaller.ipa
4. Plug in your iPhone, unlock it, tap Trust. In iloader, click Import IPA and pick SideInstaller.ipa.
5. Click Manage Pairing File → Export (Not Recommended), and save the file. Send it to your iPhone and save it in Files.
6. On your iPhone: Settings → General → VPN & Device Management → your Apple ID → Trust. Then Settings → Privacy & Security → Developer Mode → On. The phone restarts; tap Turn On after.
7. Open SideInstaller. On the Pairing file card, import the file from step 5. Sign in with your Apple ID. It can take 2–3 minutes, and Apple may send a code again.
8. Give SideInstaller its own certificate (iloader's stays on the computer, and a free Apple ID gets only one): Install tab → Custom .ipa → Paste a download link → the link from step 3 → Install. At "A certificate already exists", tap Revoke and retry, pick the one marked "signed SideInstaller", and confirm. SideInstaller installs itself again and closes. Open it again, and go on at step 12.

*Or install SideInstaller without a computer (iOS 27 or later)*
9. Install a-Shell mini from the App Store. Open it, paste this and press Return. Tap Allow when it asks about the local network.
   curl -fsSL https://raw.githubusercontent.com/FrizzleM/siboot/main/ashell/install.sh | sh
10. Install tab → SideInstaller → Install. The first time, tap Start pairing, open Settings → Privacy & Security → Developer Mode (turn it on if it's off; the phone restarts), tap Pair with siboot at the bottom, and enter your passcode and the 6-digit code. Then sign in with your Apple ID and enter the code Apple sends. Keep a-Shell open until it's done.
11. Settings → General → VPN & Device Management → your Apple ID → Trust. Open SideInstaller and sign in with your Apple ID.

*Install Memento*
12. Tools → Sources → Add a source → paste this → open Memento → Install:
    https://github.com/rajatmaheshwari2512/memento/releases/latest/download/sidestore.json
13. Open Memento: your Memento's address, email and password.
14. Turn on Backup, and set Backup quality to Storage saver.

*Automatic renewal and updates (otherwise Memento stops opening after 7 days)*
15. Shortcuts → + → name it Memento, and add these actions in this order:
    • Only with Loopback (iOS 26.4 or later, or the fallback below): Set VPN → Connect, Loopback; then Wait → 3 seconds
    • Get Contents of URL: the link from step 12
    • Get Dictionary Value: Value for apps in Contents of URL
    • Get Item from List: First Item
    • Get Dictionary Value: Value for version in Item from List
    • Set Variable: Latest
    • Get Dictionary Value: Value for downloadURL in Item from List (tap the input and pick Item from List)
    • Set Variable: Link
    • SideInstaller: Get Sideloaded Apps
    • Repeat with Each item in Sideloaded Apps, and inside it:
      • If, All are true: Repeat Item's Name is Memento, and Repeat Item's Version is not Latest (tap Repeat Item to pick Name or Version)
      • inside the If: SideInstaller: Install IPA from URL, with Link
    • After the Repeat: SideInstaller: Refresh All Apps
    Run it once: it should install nothing, then say it refreshed your apps.
16. Shortcuts → Automation → + → Time of Day → a time you're usually on Wi-Fi (e.g. 9:00 PM), Daily, Run Immediately → Run Shortcut → Memento.

*Updates*
- The shortcut installs new releases. You can also tap Update on Memento in SideInstaller → Tools → Sources.

*If something goes wrong*
- A renewal asks you to sign in or for a code: open SideInstaller and sign in.
- Below iOS 26.4, it can't connect to your iPhone: check Wi-Fi is on and try again. Still stuck? Set up Loopback (step 1) and add the Set VPN and Wait actions to your shortcut (step 15). The file iloader exports works for both.
- SideInstaller itself stops opening (no renewal for 7 days): with a computer, do steps 4, 7 and 8 again, then reinstall Memento from Tools → Sources. Without one, open a-Shell mini, type siboot, and do step 10 again, then SideInstaller → Refresh all.
- After erasing the iPhone or resetting its trusted computers: export a new pairing file (step 5) and import it in SideInstaller (Pairing file card → Replace). Without a computer, siboot pairs again in step 10.
