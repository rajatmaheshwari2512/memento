# Memento on iPhone

One-time setup, about 15 minutes. You need: a computer (Mac, Windows or Linux), your iPhone (iOS 15 or later), a cable, your Memento's address, email and password.

*On your computer*
1. Download iloader from github.com/nab138/iloader (Releases) and open it.
2. Plug in your iPhone, unlock it, tap Trust.
3. In iloader, sign in with your Apple ID and install SideStore (plain SideStore, not the LiveContainer option).

*On your iPhone*
4. Settings → Privacy & Security → Developer Mode → On (it restarts).
5. Install LocalDevVPN from the App Store, open it, tap Connect.
6. Open SideStore, sign in with your Apple ID, let it refresh.
7. SideStore → Sources → + → add:
   https://github.com/rajatmaheshwari2512/memento/releases/latest/download/sidestore.json
8. Open the Memento source → Memento → Get.
9. Open Memento: your Memento's address, email and password.
10. Turn on Backup, and set Backup quality to Storage saver.

*Automatic renewal (otherwise the app stops opening after 7 days)*
11. Shortcuts → Automation → + → Time of Day → 3:00 AM, Daily, Run Immediately → New Blank Automation, and add:
    • Set VPN: Connect, LocalDevVPN
    • Wait: 5 seconds
    • SideStore: Refresh All Apps
    • Wait: 30 seconds
    • Set VPN: Disconnect, LocalDevVPN
12. Settings → General → Background App Refresh → SideStore on. Keep the phone on Wi-Fi at night.

*Updates*
- A release on a new Immich version shows up in SideStore → My Apps → tap Update.
- Any other release: download `memento-<version>.ipa` from the repo's Releases page, then SideStore → My Apps → + → pick it.

*If something goes wrong*
- Memento won't open: SideStore → Refresh All.
- SideStore can't refresh (usually after an iOS update): plug into your computer, iloader → Manage Pairing File → Place.
