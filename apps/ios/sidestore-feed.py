# Usage: python3 -I apps/ios/sidestore-feed.py <app file> <release version> <download URL> <icon URL> > sidestore.json
import datetime
import json
import os
import plistlib
import subprocess
import sys
import tempfile
import zipfile

ipa, release, download_url, icon_url = sys.argv[1:5]

with tempfile.TemporaryDirectory() as unpacked:
    with zipfile.ZipFile(ipa) as archive:
        archive.extractall(unpacked)
    payload = os.path.join(unpacked, "Payload")
    apps = [name for name in os.listdir(payload) if name.endswith(".app")]
    if len(apps) != 1:
        sys.exit(f"Expected one app in {ipa}'s Payload, found {len(apps)}")
    app = os.path.join(payload, apps[0])
    plugins = os.path.join(app, "PlugIns")
    bundles = [app] + sorted(
        os.path.join(plugins, name) for name in (os.listdir(plugins) if os.path.isdir(plugins) else [])
    )

    with open(os.path.join(app, "Info.plist"), "rb") as file:
        info = plistlib.load(file)

    entitlements = set()
    privacy = {}
    for bundle in bundles:
        signed = subprocess.run(
            ["codesign", "-d", "--entitlements", "-", "--xml", bundle], capture_output=True, check=True
        ).stdout
        if signed.strip():
            entitlements.update(plistlib.loads(signed))
        with open(os.path.join(bundle, "Info.plist"), "rb") as file:
            for key, text in plistlib.load(file).items():
                if key.startswith("NS") and key.endswith("UsageDescription"):
                    privacy[key] = text

entitlements -= {"application-identifier", "com.apple.developer.team-identifier"}
version = info["CFBundleShortVersionString"]
build = info["CFBundleVersion"]
bundle_id = info["CFBundleIdentifier"]
size = os.path.getsize(ipa)
today = datetime.date.today().isoformat()
description = f"Memento {release}"

feed = {
    "name": "Memento",
    "identifier": f"{bundle_id}.source",
    "iconURL": icon_url,
    "apps": [
        {
            "name": "Memento",
            "bundleIdentifier": bundle_id,
            "developerName": "Memento",
            "localizedDescription": "Your photos and videos, on your own server.",
            "iconURL": icon_url,
            "category": "photo-video",
            "version": version,
            "versionDate": today,
            "versionDescription": description,
            "downloadURL": download_url,
            "size": size,
            "versions": [
                {
                    "version": version,
                    "buildVersion": build,
                    "marketingVersion": release.removeprefix("v"),
                    "date": today,
                    "localizedDescription": description,
                    "downloadURL": download_url,
                    "size": size,
                    "minOSVersion": info.get("MinimumOSVersion", "15.0"),
                }
            ],
            "appPermissions": {"entitlements": sorted(entitlements), "privacy": privacy},
        }
    ],
    "news": [],
}
json.dump(feed, sys.stdout, indent=2, ensure_ascii=False)
print()
