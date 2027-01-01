#!/bin/bash
# Prepare local archives or sign a copy with an explicitly selected identity.
# No automatic provisioning, notarization, submission, or installation.
set -euo pipefail
umask 077
export DEVELOPER_DIR=${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}
src=$(cd "$(dirname "$0")" && pwd)
if [[ $# != 3 || ! -f "$2" ]]; then
  echo 'Run bash distribute.sh prepare|sign-mac|sign-ios Studio.html /path/to/output' >&2
  exit 2
fi
mkdir -p "$3"
out=$(cd "$3" && pwd -P)
html=$2
archive() {
  local platform=$1 app=$2 file=$3
  local destination="$out/$platform.xcarchive" symbols
  local metadata="$destination/Info.plist" bundle="$app/Info.plist"
  if [[ "$platform" == Mac ]]; then bundle="$app/Contents/Info.plist"; fi
  mkdir -p "$destination/Products/Applications" "$destination/dSYMs"
  ditto "$app" "$destination/Products/Applications/TuneBuild.app"
  symbols="$destination/dSYMs/TuneBuild.app.dSYM"
  ditto "$(dirname "$app")/TuneBuild.dSYM" "$symbols"
  local uuids
  uuids=$(xcrun dwarfdump --uuid "$file" | awk '{print $2,$3}' | sort)
  [[ -n "$uuids" && "$uuids" == "$(xcrun dwarfdump --uuid "$symbols" | awk '{print $2,$3}' | sort)" ]]
  plutil -create xml1 "$metadata"
  plutil -insert ArchiveVersion -integer 2 "$metadata"
  plutil -insert Name -string TuneBuild "$metadata"
  plutil -insert SchemeName -string TuneBuild "$metadata"
  plutil -insert CreationDate -date "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$metadata"
  plutil -insert ApplicationProperties -dictionary "$metadata"
  plutil -insert ApplicationProperties.ApplicationPath -string Applications/TuneBuild.app "$metadata"
  for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion; do
    plutil -insert "ApplicationProperties.$key" -string "$(plutil -extract "$key" raw "$bundle")" "$metadata"
  done
  plutil -lint "$metadata" "$bundle"
  echo "$destination"
}

case "$1" in
  prepare)
    if [[ -e "$out/iOS.xcarchive" || -e "$out/Mac.xcarchive" ]]; then
      echo 'Choose a fresh output directory to keep earlier archives intact.' >&2
      exit 1
    fi
    bash "$src/build.sh" universal "$html" "$out"
    bash "$src/build.sh" device "$html" "$out"
    archive Mac "$out/Universal/TuneBuild.app" "$out/Universal/TuneBuild.app/Contents/MacOS/TuneBuild"
    archive iOS "$out/Device/TuneBuild.app" "$out/Device/TuneBuild.app/TuneBuild"
    ;;
  sign-mac)
    : "${TUNE_DEVELOPER_ID:?Set TUNE_DEVELOPER_ID to the Developer ID Application signing identity.}"
    [[ "$TUNE_DEVELOPER_ID" == "Developer ID Application: "* ]] || exit 2
    source="$out/Mac.xcarchive/Products/Applications/TuneBuild.app"
    app="$out/SignedMac/TuneBuild.app"
    cmp "$html" "$source/Contents/Resources/Studio.html"
    [[ ! -e "$app" ]] || exit 1
    ditto "$source" "$app"
    codesign --force --timestamp --options runtime --sign "$TUNE_DEVELOPER_ID" "$app"
    codesign --verify --strict "$app"
    ditto -c -k --keepParent "$app" "$out/TuneBuild-Mac.zip"
    ;;
  sign-ios)
    : "${TUNE_IOS_IDENTITY:?Set TUNE_IOS_IDENTITY to the Apple Distribution signing identity.}"
    : "${TUNE_IOS_PROFILE:?Set TUNE_IOS_PROFILE to the matching iOS distribution profile.}"
    [[ "$TUNE_IOS_IDENTITY" == "Apple Distribution: "* && -f "$TUNE_IOS_PROFILE" ]] || exit 2
    source="$out/iOS.xcarchive/Products/Applications/TuneBuild.app"
    app="$out/SignedIOS/Payload/TuneBuild.app"
    cmp "$html" "$source/Studio.html"
    [[ ! -e "$app" ]] || exit 1
    # Keep profile material outside the checkout. Use only the app's own ID
    # and team. This client needs no additional service entitlements.
    mkdir -p "$out/SignedIOS"
    profile="$out/SignedIOS/Profile.plist"
    security cms -D -i "$TUNE_IOS_PROFILE" -o "$profile"
    team=$(plutil -extract TeamIdentifier.0 raw "$profile")
    identifier=$(plutil -extract CFBundleIdentifier raw "$source/Info.plist")
    [[ $(plutil -extract Entitlements.application-identifier raw "$profile") == "$team.$identifier" ]]
    [[ $(plutil -extract Entitlements.get-task-allow raw "$profile") == false ]]
    entitlements="$out/SignedIOS/Entitlements.plist"
    plutil -create xml1 "$entitlements"
    plutil -insert application-identifier -string "$team.$identifier" "$entitlements"
    /usr/libexec/PlistBuddy -c "Add :com.apple.developer.team-identifier string $team" "$entitlements"
    if [[ $(plutil -extract Entitlements.beta-reports-active raw "$profile" 2>/dev/null || true) == true ]]; then
      plutil -insert beta-reports-active -bool true "$entitlements"
    fi
    ditto "$source" "$app"
    cp "$TUNE_IOS_PROFILE" "$app/embedded.mobileprovision"
    codesign --force --timestamp=none --generate-entitlement-der --sign "$TUNE_IOS_IDENTITY" --entitlements "$entitlements" "$app"
    codesign --verify --strict "$app"
    ditto -c -k --keepParent "$out/SignedIOS/Payload" "$out/TuneBuild.ipa"
    ;;
  *) echo 'Choose prepare, sign-mac, or sign-ios.' >&2; exit 2 ;;
esac
