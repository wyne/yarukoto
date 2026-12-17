#!/bin/bash
# Builds, Developer ID-signs, notarizes, staples, and packages Yarukoto for
# direct download outside the Mac App Store.
#
#   npm run mac:release
#   MAC_VERSION=1.0.1 MAC_BUILD_NUMBER=2026092701 npm run mac:release
#
# Prerequisites:
#   - Developer ID Application identity in the login keychain
#   - `notarytool` keychain profile (default: yarukoto-notary), or an App Store
#     Connect API key in NOTARY_KEY (a path to the .p8), NOTARY_KEY_ID and
#     NOTARY_ISSUER, which is how CI notarizes (.github/workflows/desktop-release.yml)
#   - Optional: MAC_PROVISIONING_PROFILE, a Developer ID provisioning profile for
#     the app's bundle id, which lets the app keep credentials in the Keychain
#   - Optional: SPARKLE_PUBLIC_ED_KEY, the public half of the update signing key
#     (`generate_keys -p`). With it the app updates itself in place, and the
#     release gets an appcast.xml beside the DMG (scripts/sparkle.sh). Its private
#     half is read from SPARKLE_ED_KEY_FILE, or from the login Keychain.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"
. scripts/require-deps.sh
. scripts/sparkle.sh

export LANG="${LANG:-en_US.UTF-8}"
export LC_ALL="${LC_ALL:-$LANG}"

TEAM_ID="${APPLE_TEAM_ID:-NMBVD647S6}"
NOTARY_PROFILE="${NOTARY_PROFILE:-yarukoto-notary}"
MAC_VERSION="${MAC_VERSION:-$(node -p "require('../package.json').version")}"
MAC_BUILD_NUMBER="${MAC_BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
IDENTITY="Developer ID Application: Justin Wyne ($TEAM_ID)"

if ! security find-identity -v -p codesigning | grep -Fq "$IDENTITY"; then
  echo "Missing signing identity: $IDENTITY" >&2
  echo "Create or download it in Xcode > Settings > Apple Accounts > Manage Certificates." >&2
  exit 1
fi

echo "Preparing Yarukoto $MAC_VERSION ($MAC_BUILD_NUMBER) for Mac Catalyst..."
if [ "${SKIP_PREBUILD:-0}" != "1" ]; then
  MAC_CATALYST=1 \
  MAC_VERSION="$MAC_VERSION" \
  MAC_BUILD_NUMBER="$MAC_BUILD_NUMBER" \
    npx expo prebuild --platform ios --clean
fi

WORKSPACE=$(find ios -maxdepth 1 -name '*.xcworkspace' -type d -print -quit)
if [ -z "$WORKSPACE" ]; then
  echo "Expo prebuild did not create an Xcode workspace." >&2
  exit 1
fi
SCHEME=$(basename "$WORKSPACE" .xcworkspace)

RELEASE_ROOT="dist/macos/$MAC_VERSION-$MAC_BUILD_NUMBER"
ARCHIVE_PATH="$RELEASE_ROOT/$SCHEME.xcarchive"
PACKAGE_DIR="$RELEASE_ROOT/package"
DOWNLOAD_DMG="$RELEASE_ROOT/$SCHEME-$MAC_VERSION.dmg"

mkdir -p "$RELEASE_ROOT" "$PACKAGE_DIR"

if [ "${SKIP_ARCHIVE:-0}" != "1" ]; then
  xcodebuild \
    -quiet \
    -workspace "$WORKSPACE" \
    -scheme "$SCHEME" \
    -configuration Release \
    -destination 'generic/platform=macOS,variant=Mac Catalyst' \
    -archivePath "$ARCHIVE_PATH" \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    archive
fi

APP=$(find "$ARCHIVE_PATH/Products/Applications" -maxdepth 1 -name '*.app' -type d -print -quit)
if [ -z "$APP" ]; then
  echo "The archive does not contain a Mac application." >&2
  exit 1
fi

# Keep the final app outside the archive so stapling and packaging do not alter
# Xcode's archival copy.
if [ -d "$PACKAGE_DIR/$(basename "$APP")" ]; then
  rm -rf "$PACKAGE_DIR/$(basename "$APP")"
fi
ditto "$APP" "$PACKAGE_DIR/$(basename "$APP")"
APP="$PACKAGE_DIR/$(basename "$APP")"

# Some React Native prebuilt Catalyst frameworks currently contain both a flat
# framework and a second, fully copied Versions hierarchy. Xcode 27 considers
# that bundle ambiguous when codesigning it. Convert those copies into the
# standard macOS framework symlink layout. The app links to Versions/A, so that
# directory must remain present at runtime.
while IFS= read -r -d '' FRAMEWORK; do
  FRAMEWORK_NAME=$(basename "$FRAMEWORK" .framework)
  if [ -f "$FRAMEWORK/$FRAMEWORK_NAME" ] && \
     [ ! -L "$FRAMEWORK/$FRAMEWORK_NAME" ] && \
     [ -f "$FRAMEWORK/Versions/A/$FRAMEWORK_NAME" ]; then
    while IFS= read -r -d '' RESOURCE_BUNDLE; do
      mv "$RESOURCE_BUNDLE" "$FRAMEWORK/Versions/A/Resources/"
    done < <(find "$FRAMEWORK" -maxdepth 1 -type d -name '*.bundle' -print0)
    rm -f "$FRAMEWORK/$FRAMEWORK_NAME"
    rm -rf "$FRAMEWORK/Resources" "$FRAMEWORK/Versions/Current"
    ln -s A "$FRAMEWORK/Versions/Current"
    ln -s "Versions/Current/$FRAMEWORK_NAME" "$FRAMEWORK/$FRAMEWORK_NAME"
    ln -s Versions/Current/Resources "$FRAMEWORK/Resources"
  fi
done < <(find "$APP/Contents" -depth -type d -name '*.framework' -print0)

# Sign from the inside out. Letting CocoaPods sign while embedding frameworks
# fails on the React framework above; explicit post-build signing also keeps the
# exact Developer ID workflow visible and reproducible.
while IFS= read -r -d '' ITEM; do
  codesign --force --timestamp --options runtime --sign "$IDENTITY" "$ITEM"
done < <(find "$APP/Contents" -depth -type f -name '*.dylib' -print0)

# A few React Native dependency frameworks contain nested resource bundles.
# Codesign treats them as subcomponents, so they must be signed before their
# containing framework even though they have no executable of their own.
while IFS= read -r -d '' ITEM; do
  codesign --force --timestamp --options runtime --sign "$IDENTITY" "$ITEM"
done < <(find "$APP/Contents" -depth -type d \
  \( -name '*.bundle' -o -name '*.appex' -o -name '*.xpc' \) -print0)

while IFS= read -r -d '' ITEM; do
  codesign --force --timestamp --options runtime --sign "$IDENTITY" "$ITEM"
done < <(find "$APP/Contents" -depth -type d -name '*.framework' -print0)

ENTITLEMENTS="ios/$SCHEME/$SCHEME.entitlements"
if [ ! -f "$ENTITLEMENTS" ]; then
  echo "Missing generated Catalyst entitlements: $ENTITLEMENTS" >&2
  exit 1
fi
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist")"
# Signing adds to a copy, so the generated project's file is left as prebuild wrote it.
SIGNING_ENTITLEMENTS="$(mktemp -t yarukoto-entitlements).plist"
cp "$ENTITLEMENTS" "$SIGNING_ENTITLEMENTS"
ENTITLEMENTS="$SIGNING_ENTITLEMENTS"

# Sparkle, the in-place updater. The feed is the latest release's appcast.xml,
# which only exists once the release is published with every download attached.
# Automatic checks are on from the first launch rather than asked about on the
# second, as Sparkle would by default: the app already had a manual update check,
# and this only makes it quicker to act on. A sandboxed app can't replace itself,
# so Sparkle's installer runs as a launcher service the app reaches by Mach name.
SPARKLE_DIR="$ROOT_DIR/dist/macos/.sparkle"
if [ -n "${SPARKLE_PUBLIC_ED_KEY:-}" ]; then
  # The feed advertises MAC_VERSION and MAC_BUILD_NUMBER, so the app has to be
  # that build. A reused prebuild (SKIP_PREBUILD) keeps its old numbers, and a
  # feed newer than the app it serves would offer the same update forever.
  BUILT_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"
  BUILT_BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Contents/Info.plist")"
  if [ "$BUILT_VERSION" != "$MAC_VERSION" ] || [ "$BUILT_BUILD" != "$MAC_BUILD_NUMBER" ]; then
    echo "The app is $BUILT_VERSION ($BUILT_BUILD), but this release is $MAC_VERSION ($MAC_BUILD_NUMBER)." >&2
    echo "Rebuild without SKIP_PREBUILD, or set MAC_VERSION and MAC_BUILD_NUMBER to match." >&2
    exit 1
  fi
  fetch_sparkle "$SPARKLE_DIR"
  embed_sparkle "$SPARKLE_DIR" "$APP" "$IDENTITY"
  /usr/libexec/PlistBuddy \
    -c "Add :SUFeedURL string https://github.com/wyne/yarukoto/releases/latest/download/appcast.xml" \
    -c "Add :SUPublicEDKey string $SPARKLE_PUBLIC_ED_KEY" \
    -c "Add :SUEnableInstallerLauncherService bool true" \
    -c "Add :SUEnableAutomaticChecks bool true" \
    -c "Add :SUVerifyUpdateBeforeExtraction bool true" \
    -c "Add :SUAllowsPackageUpdates bool false" \
    "$APP/Contents/Info.plist"
  /usr/libexec/PlistBuddy \
    -c "Add :com.apple.security.temporary-exception.mach-lookup.global-name array" \
    -c "Add :com.apple.security.temporary-exception.mach-lookup.global-name:0 string $BUNDLE_ID-spks" \
    -c "Add :com.apple.security.temporary-exception.mach-lookup.global-name:1 string $BUNDLE_ID-spki" \
    "$ENTITLEMENTS"
else
  echo "SPARKLE_PUBLIC_ED_KEY is not set: building without in-place updates." >&2
fi

# The Keychain needs an application identifier on a Catalyst app, and outside
# the App Store only an embedded Developer ID provisioning profile can grant
# one. Without MAC_PROVISIONING_PROFILE the app still runs, but keeps its
# credentials in its sandbox container instead (client/src/data/storage.ts).
if [ -n "${MAC_PROVISIONING_PROFILE:-}" ]; then
  if [ ! -f "$MAC_PROVISIONING_PROFILE" ]; then
    echo "Missing provisioning profile: $MAC_PROVISIONING_PROFILE" >&2
    exit 1
  fi
  cp "$MAC_PROVISIONING_PROFILE" "$APP/Contents/embedded.provisionprofile"
  /usr/libexec/PlistBuddy \
    -c "Add :com.apple.application-identifier string $TEAM_ID.$BUNDLE_ID" \
    -c "Add :com.apple.developer.team-identifier string $TEAM_ID" \
    -c "Add :keychain-access-groups array" \
    -c "Add :keychain-access-groups:0 string $TEAM_ID.$BUNDLE_ID" \
    "$ENTITLEMENTS"
fi
codesign --force --timestamp --options runtime \
  --entitlements "$ENTITLEMENTS" \
  --sign "$IDENTITY" \
  "$APP"

codesign --verify --deep --strict --verbose=2 "$APP"

# A signed disk image is the most reliable website download for Catalyst. In
# particular, Xcode 27's stapler corrupts this Catalyst app when asked to attach
# a ticket directly to the .app. Stapling the signed DMG gives Gatekeeper the
# same offline proof while leaving the inner app's signature untouched.
#
# The image opens to a window with a background, the app, and a link to
# Applications to drag it onto (scripts/dmg-settings.py). dmgbuild writes that
# layout without driving Finder, so it works on a CI runner too; it's installed
# into a throwaway virtualenv rather than touching the system Python.
DMGBUILD_VENV="$RELEASE_ROOT/.dmgbuild"
if [ ! -x "$DMGBUILD_VENV/bin/dmgbuild" ]; then
  python3 -m venv "$DMGBUILD_VENV"
  "$DMGBUILD_VENV/bin/pip" install --quiet dmgbuild==1.6.7
fi
rm -f "$DOWNLOAD_DMG"
"$DMGBUILD_VENV/bin/dmgbuild" \
  -s scripts/dmg-settings.py \
  -D app="$APP" \
  -D background=assets/dmg/background.png \
  "$SCHEME" \
  "$DOWNLOAD_DMG"
codesign --force --timestamp --sign "$IDENTITY" "$DOWNLOAD_DMG"
if [ -n "${NOTARY_KEY:-}" ]; then
  NOTARY_AUTH=(--key "$NOTARY_KEY" --key-id "$NOTARY_KEY_ID" --issuer "$NOTARY_ISSUER")
else
  NOTARY_AUTH=(--keychain-profile "$NOTARY_PROFILE")
fi
xcrun notarytool submit "$DOWNLOAD_DMG" "${NOTARY_AUTH[@]}" --wait
xcrun stapler staple "$DOWNLOAD_DMG"
xcrun stapler validate "$DOWNLOAD_DMG"
spctl --assess --type execute --verbose=4 "$APP"
hdiutil verify "$DOWNLOAD_DMG"

shasum -a 256 "$DOWNLOAD_DMG" > "$DOWNLOAD_DMG.sha256"

# The feed is written last, over the stapled DMG: its signature covers the exact
# bytes people download.
APPCAST="$RELEASE_ROOT/appcast.xml"
rm -f "$APPCAST"
if [ -n "${SPARKLE_PUBLIC_ED_KEY:-}" ]; then
  MIN_MACOS="$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$APP/Contents/Info.plist" 2>/dev/null || echo 12.0)"
  APP_PUBLIC_KEY="$(/usr/libexec/PlistBuddy -c 'Print :SUPublicEDKey' "$APP/Contents/Info.plist")"
  write_appcast "$APPCAST" "$DOWNLOAD_DMG" "$MAC_VERSION" "$MAC_BUILD_NUMBER" "$MIN_MACOS" "$APP_PUBLIC_KEY"
fi

echo
echo "Release ready:"
echo "  $ROOT_DIR/$DOWNLOAD_DMG"
echo "  $ROOT_DIR/$DOWNLOAD_DMG.sha256"
if [ -f "$APPCAST" ]; then echo "  $ROOT_DIR/$APPCAST"; fi
