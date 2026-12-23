#!/usr/bin/env bash
# Usage: apps/ios/build.sh           simulator
#        apps/ios/build.sh device    plugged-in iPhone
#        apps/ios/build.sh ipa       an unsigned app file, for SideStore or AltStore to sign
#        MEMENTO_ENV_FILE=/path/to/file apps/ios/build.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
src="$repo/immich"
env_file="${MEMENTO_ENV_FILE:-$repo/.env}"
. "$repo/apps/mobile-build.sh"

target="${1:-simulator}"
case "$target" in
  simulator | device | ipa) ;;
  *)
    echo "Usage: apps/ios/build.sh [device | ipa]" >&2
    exit 1
    ;;
esac

if [ "$(uname)" != Darwin ] || ! xcodebuild -version >/dev/null 2>&1; then
  echo "The iPhone app builds only on a Mac with Xcode (docs/setup-iphone.md). If Xcode is installed," >&2
  echo "select it: sudo xcode-select -s /Applications/Xcode.app" >&2
  exit 1
fi
if ! command -v pod >/dev/null; then
  echo "CocoaPods is missing: brew install cocoapods" >&2
  exit 1
fi

bundle_id="$(env_value MEMENTO_IOS_BUNDLE_ID)"
team_id="$(env_value MEMENTO_IOS_TEAM_ID)"
free_signing="$(env_value MEMENTO_IOS_FREE_SIGNING)"
case "$bundle_id" in *[!A-Za-z0-9.-]*)
  echo "MEMENTO_IOS_BUNDLE_ID may have only letters, digits, dots and hyphens, like xyz.yourname.memento." >&2
  exit 1
  ;;
esac
if [ "$target" = device ] && { [ -z "$bundle_id" ] || [ -z "$team_id" ]; }; then
  echo "Installing on an iPhone needs MEMENTO_IOS_BUNDLE_ID and MEMENTO_IOS_TEAM_ID in $env_file" >&2
  echo "(docs/setup-iphone.md)." >&2
  exit 1
fi
if [ "$target" = ipa ] && [ -z "$bundle_id" ]; then
  echo "An app file needs MEMENTO_IOS_BUNDLE_ID in $env_file: a free Apple ID can't install an app" >&2
  echo "under Immich's own ID (docs/setup-iphone.md)." >&2
  exit 1
fi
if [ "$target" = ipa ]; then
  version="$(sed -n 's/^immich_version: *//p' "$repo/host/roles/immich/defaults/main.yml")"
  code_version="v$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$src/server/package.json" | head -n 1)"
  if [ -z "$version" ] || [ "$version" != "$code_version" ]; then
    echo "immich/ is Immich $code_version, but immich_version in host/roles/immich/defaults/main.yml is '$version'." >&2
    exit 1
  fi
  commit="$(git -C "$repo" rev-parse --short HEAD)"
  if [ -n "$(git -C "$repo" status --porcelain -- immich/mobile/lib immich/mobile/ios immich/mobile/pubspec.yaml)" ]; then
    commit="$commit-uncommitted"
  fi
fi

if [ -n "$bundle_id" ]; then
  {
    echo "// Written by apps/ios/build.sh from MEMENTO_IOS_* in .env, on each build."
    if [ -n "$team_id" ]; then echo "IMMICH_TEAM_ID = $team_id"; fi
    echo "IMMICH_BUNDLE_ID_PROD = $bundle_id"
    echo "IMMICH_BUNDLE_ID_DEV = $bundle_id"
    echo "IMMICH_GROUP_ID = group.$bundle_id"
    if [ "$free_signing" = 1 ] || [ "$target" = ipa ]; then
      echo "MEMENTO_RUNNER_ENTITLEMENTS = Runner/RunnerFreeSigning.entitlements"
    fi
  } > "$src/mobile/ios/Signing.local.xcconfig"
else
  rm -f "$src/mobile/ios/Signing.local.xcconfig"
fi

save_build_inputs
trap restore_build_inputs EXIT

generate_code

echo "== Installing CocoaPods packages"
mise run //mobile:install:ios

if [ "$target" = device ]; then
  echo "== Building for the iPhone, installing and opening it"
  echo "(when it's open, press q here: the app stays on the iPhone)"
  mise exec -- flutter run --release
  exit 0
fi

if [ "$target" = ipa ]; then
  echo "== Building the app file (SideStore or AltStore signs it with your Apple ID)"
  immich="${version#v}"
  mise exec -- flutter build ios --release --no-codesign --dart-define=MEMENTO_IMMICH_VERSION="$immich"
  mkdir -p "$here/dist"
  out="$here/dist/memento-$version-$commit.ipa"
  set -- build/ios/iphoneos/*.app
  app="$1"
  build_number="$(git -C "$repo" rev-list --count HEAD)"
  for plist in "$app/Info.plist" "$app"/PlugIns/*.appex/Info.plist; do
    /usr/libexec/PlistBuddy -c "Set :CFBundleVersion $build_number" "$plist"
    /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${immich%.*}.$build_number" "$plist"
  done
  entitlements="$(mktemp)"
  cp ios/Runner/RunnerFreeSigning.entitlements "$entitlements"
  /usr/libexec/PlistBuddy -c "Set :com.apple.security.application-groups:0 group.$bundle_id" "$entitlements"
  find "$app/Frameworks" -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -exec codesign --force --sign - {} +
  for extension in "$app"/PlugIns/*.appex; do
    codesign --force --sign - --entitlements "$entitlements" "$extension"
  done
  codesign --force --sign - --entitlements "$entitlements" "$app"
  rm -f "$entitlements"
  pack="$(mktemp -d)"
  mkdir "$pack/Payload"
  cp -R "$app" "$pack/Payload/"
  rm -f "$out"
  (cd "$pack" && zip -qry "$out" Payload)
  rm -rf "$pack"
  echo "Built $out ($(du -h "$out" | cut -f1))"
  exit 0
fi

echo "== Building for the simulator"
mise exec -- flutter build ios --simulator --debug
set -- build/ios/iphonesimulator/*.app
app="$(cd "$1" && pwd)"
app_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
echo "Built $app"
echo "To open it in the simulator:"
echo "  open -a Simulator"
echo "  xcrun simctl install booted '$app'"
echo "  xcrun simctl launch booted $app_id"
