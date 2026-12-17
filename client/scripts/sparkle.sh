# Sourced by release-mac.sh. Sparkle is the Mac app's updater: it checks the
# release feed, downloads a new version, verifies it and installs it in place.
#
# It ships as a prebuilt, notarizable macOS framework, pinned here by version and
# checksum. A Catalyst target can't link a macOS framework, so the release build
# copies it into the finished app and the app loads it at runtime
# (modules/mac-updater). Development builds (`npm run mac`) don't include it, and
# fall back to the release-page check in src/data/appUpdates.ts.

SPARKLE_VERSION=2.11.0
SPARKLE_SHA256=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e

# Downloads and unpacks Sparkle into $1, once.
fetch_sparkle() {
  local dir="$1"
  if [ -f "$dir/.complete-$SPARKLE_VERSION" ]; then return; fi
  rm -rf "$dir"
  mkdir -p "$dir"
  curl -fsSL --retry 3 -o "$dir/Sparkle.tar.xz" \
    "https://github.com/sparkle-project/Sparkle/releases/download/$SPARKLE_VERSION/Sparkle-$SPARKLE_VERSION.tar.xz"
  echo "$SPARKLE_SHA256  $dir/Sparkle.tar.xz" | shasum -a 256 -c -
  tar -xJf "$dir/Sparkle.tar.xz" -C "$dir"
  rm "$dir/Sparkle.tar.xz"
  touch "$dir/.complete-$SPARKLE_VERSION"
}

# Copies Sparkle.framework into the app at $2 and signs it with identity $3,
# from the inside out, as Sparkle documents for re-signing. Not --deep, which
# would give the XPC services the wrong entitlements.
embed_sparkle() {
  local dir="$1" app="$2" identity="$3"
  local framework="$app/Contents/Frameworks/Sparkle.framework"
  local version_dir="$framework/Versions/B"
  mkdir -p "$app/Contents/Frameworks"
  rm -rf "$framework"
  ditto "$dir/Sparkle.framework" "$framework"
  # Headers are for compiling against Sparkle, which nothing here does.
  rm -rf "$version_dir/Headers" "$version_dir/PrivateHeaders" "$version_dir/Modules" \
    "$framework/Headers" "$framework/PrivateHeaders" "$framework/Modules"

  local sign=(codesign --force --timestamp --options runtime --sign "$identity")
  "${sign[@]}" "$version_dir/XPCServices/Installer.xpc"
  "${sign[@]}" --preserve-metadata=entitlements "$version_dir/XPCServices/Downloader.xpc"
  "${sign[@]}" "$version_dir/Autoupdate"
  "${sign[@]}" "$version_dir/Updater.app"
  "${sign[@]}" "$framework"
}

# Writes the update feed for one release to $1: the DMG at $2, which must be the
# final stapled file, served from the release tagged v$3, built as $4 (the app's
# CFBundleVersion, which is what Sparkle compares) for macOS $5 and later. $6 is
# the public key the packaged app holds (its SUPublicEDKey).
#
# The DMG is signed with the EdDSA key in the file named by SPARKLE_ED_KEY_FILE,
# or with the one `generate_keys` put in the login Keychain when that is unset.
# The release notes are this version's section of CHANGELOG.md.
write_appcast() {
  local out="$1" dmg="$2" version="$3" build="$4" min_os="$5" public_key="$6"
  local dir="$SPARKLE_DIR"
  local signature
  if [ -n "${SPARKLE_ED_KEY_FILE:-}" ]; then
    signature=$("$dir/bin/sign_update" --ed-key-file "$SPARKLE_ED_KEY_FILE" "$dmg")
  else
    signature=$("$dir/bin/sign_update" "$dmg")
  fi
  # sign_update prints: sparkle:edSignature="..." length="..."
  if ! [[ "$signature" =~ ^sparkle:edSignature=\"[A-Za-z0-9+/=]+\"\ length=\"[0-9]+\"$ ]]; then
    echo "Unexpected sign_update output: $signature" >&2
    return 1
  fi
  # sign_update only sees the private key. Check the signature against the key
  # the app was built with, so a mismatched pair fails here instead of shipping
  # an app that rejects every update after it.
  local ed_signature="${signature#sparkle:edSignature=\"}"
  ed_signature="${ed_signature%%\"*}"
  node "$(dirname "${BASH_SOURCE[0]}")/verify-update-signature.js" "$public_key" "$ed_signature" "$dmg" || return 1

  local notes
  notes=$(changelog_section "$version")
  local repo="https://github.com/wyne/yarukoto"
  cat > "$out" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Yarukoto</title>
    <link>$repo/releases</link>
    <item>
      <title>Yarukoto $version</title>
      <pubDate>$(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S +0000')</pubDate>
      <sparkle:version>$build</sparkle:version>
      <sparkle:shortVersionString>$version</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>$min_os</sparkle:minimumSystemVersion>
      <sparkle:fullReleaseNotesLink>$repo/releases/tag/v$version</sparkle:fullReleaseNotesLink>
      <description sparkle:format="markdown"><![CDATA[
$notes
]]></description>
      <enclosure url="$repo/releases/download/v$version/Yarukoto-mac.dmg" type="application/octet-stream" $signature />
    </item>
  </channel>
</rss>
EOF
}

# This version's notes from CHANGELOG.md, without the version heading and with
# the issue and commit links that follow each entry removed, which read as noise
# in the update window.
changelog_section() {
  local version="$1"
  local changelog
  changelog="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/CHANGELOG.md"
  awk -v v="$version" '
    /^## / { if (found) exit; if (index($0, "[" v "]") || $0 == "## " v) { found = 1; next } }
    found { print }
  ' "$changelog" |
    sed -E 's/ \(\[#[0-9]+\]\([^)]*\)\)//g; s/ \(\[[0-9a-f]{7}\]\([^)]*\)\)//g; s/]]>/]]]]><![CDATA[>/g' |
    cat -s
}
