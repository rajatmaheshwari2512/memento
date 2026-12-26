# Memento on iPhone

One-time setup, about 30 minutes. You need: your iPhone (iOS 17.4 or later) on Wi-Fi, your Apple ID (a free one works), and your Memento's address, email and password. Below iOS 27 you also need a computer (Mac, Windows or Linux) and a cable, once.

*Heads-up:* since December 2026 Apple turns down sign-ins from SideStore and iloader (error -29004), so these steps use [SideInstaller](https://github.com/FrizzleM/SideInstaller), which gets past it, installed with [siboot](https://github.com/FrizzleM/siboot).

*Pairing (once)*
1. iOS 27 or later: install WireGuard from the App Store. In Safari, open https://sideinstaller.net/assets/Loopback.conf and save it to Files. In WireGuard: + → Create from file or archive → pick it. Turn Loopback on.
2. Below iOS 27, on a computer: download idevice_pair from github.com/jkcoxson/idevice_pair (Releases; on Windows, install iTunes first) and open it. Plug in your iPhone, unlock it, tap Trust. In idevice_pair: your iPhone → under Pairing file pick Lockdown → Create (it may say Load) → Save to file… Send the file to your iPhone and save it in Files.

*Install SideInstaller (it installs and renews Memento)*
3. Install a-Shell mini from the App Store. Open it, paste this and press Return. Tap Allow when it asks about the local network.
   curl -fsSL https://raw.githubusercontent.com/FrizzleM/siboot/main/ashell/install.sh | sh
4. Below iOS 27: on the page that opens (siboot), tap Import a pairing file and pick the file from step 2.
5. Install tab → SideInstaller → Install.
   • iOS 27 or later, the first time: tap Start pairing, open Settings → Privacy & Security → Developer Mode (turn it on if it's off; the phone restarts), tap Pair with siboot at the bottom, and enter your passcode and the 6-digit code.
   • Then sign in with your Apple ID and enter the code Apple sends. Keep a-Shell open until it's done.
6. Settings → General → VPN & Device Management → your Apple ID → Trust.
7. Below iOS 27: Settings → Privacy & Security → Developer Mode → On. It shows up only after step 5. The phone restarts; tap Turn On after.

*Install Memento*
8. Open SideInstaller and sign in with your Apple ID. It can take 2–3 minutes, and Apple may send a code again.
9. Tools → Sources → Add a source → paste this → open Memento → Install:
   https://github.com/rajatmaheshwari2512/memento/releases/latest/download/sidestore.json
10. Open Memento: your Memento's address, email and password.
11. Turn on Backup, and set Backup quality to Storage saver.

*Automatic renewal and updates (otherwise Memento stops opening after 7 days)*
12. Shortcuts → + → name it Memento, and add these actions in this order:
    • Only with Loopback (iOS 27 or later, or the fallback below): Set VPN → Connect, Loopback; then Wait → 3 seconds
    • SideInstaller: Refresh All Apps
    • Get Contents of URL: the link from step 9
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
    Run it once: it should say it refreshed Memento, and install nothing.
13. Shortcuts → Automation → + → Time of Day → a time you're usually on Wi-Fi (e.g. 9:00 PM), Daily, Run Immediately → Run Shortcut → Memento.

*Updates*
- The shortcut installs new releases. You can also tap Update on Memento in SideInstaller → Tools → Sources.

*If something goes wrong*
- A renewal asks you to sign in or for a code: open SideInstaller and sign in.
- Below iOS 27, it can't connect to your iPhone: check Wi-Fi is on and try again. Still stuck? Use Loopback: in idevice_pair pick Remote pairing instead of Lockdown and keep the iPhone unlocked until it's done, set up WireGuard as in step 1, import the new file (in siboot before step 5, or later in SideInstaller: Import pairing file, or Replace), and add the Set VPN and Wait actions to your shortcut (step 12).
- SideInstaller itself stops opening (no renewal for 7 days): open a-Shell mini, type siboot, and do step 5 again. Then SideInstaller → Refresh all.
- After erasing the iPhone or resetting its trusted computers: make a new pairing file and import it in SideInstaller.
