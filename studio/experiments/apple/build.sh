#!/bin/bash
# Build locally with the selected Xcode SDK. No provisioning or dependency downloads.
set -eu
if [[ $# != 3 || ! -f "$2" ]]; then
  echo 'Run bash build.sh previews|mac|simulator|check|simulator-check|universal|device Studio.html /path/to/output' >&2
  exit 2
fi

export DEVELOPER_DIR=${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}
src=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$3"
out=$(cd "$3" && pwd -P)
arch=$(uname -m)
case "$1" in
  previews)
    bash "$src/build.sh" mac "$2" "$out"
    bash "$src/build.sh" simulator "$2" "$out"
    cmp "$2" "$out/TuneBuild.app/Contents/Resources/Studio.html"
    cmp "$2" "$out/Simulator/TuneBuild.app/Studio.html"
    plutil -lint "$out/TuneBuild.app/Contents/Info.plist" "$out/Simulator/TuneBuild.app/Info.plist"
    exit 0
    ;;
  mac|check|universal)
    platform=macosx
    target="$arch-apple-macosx14.0"
    sources=("$src/Mac.swift" "$src/MakeMac.swift")
    app="$out/TuneBuild.app"
    if [[ "$1" == universal ]]; then app="$out/Universal/TuneBuild.app"; fi
    if [[ "$1" == check ]]; then
      sources+=(-D CHECK "$src/Check.swift" "$src/MakeCheck.swift")
      app="$out/Check.app"
    fi
    bundle="$app/Contents"
    binary="$bundle/MacOS"
    resources="$bundle/Resources"
    plist="$src/Mac.plist"
    ;;
  simulator|simulator-check|device)
    platform=iphonesimulator
    target="$arch-apple-ios17.0-simulator"
    sources=("$src/Mobile.swift" "$src/FilesProject.swift" "$src/MakeMobile.swift")
    bundle="$out/Simulator/TuneBuild.app"
    if [[ "$1" == device ]]; then
      bundle="$out/Device/TuneBuild.app"
      platform=iphoneos
      target=arm64-apple-ios17.0
    fi
    if [[ "$1" == simulator-check ]]; then
      sources+=(-D CHECK "$src/Check.swift" "$src/MakeCheck.swift")
      bundle="$out/SimulatorCheck/TuneBuild.app"
    fi
    app="$bundle"
    binary="$bundle"
    resources="$bundle"
    plist="$src/Mobile.plist"
    ;;
  *) echo 'Choose previews, mac, simulator, check, simulator-check, universal, or device.' >&2; exit 2 ;;
esac

mkdir -p "$binary" "$resources"
sdk=$(xcrun --sdk "$platform" --show-sdk-path)
flags=(-whole-module-optimization)
if [[ "$1" == universal || "$1" == device ]]; then
  flags+=(-O -g -debug-prefix-map "$src"=experiments/apple -Xlinker -no_adhoc_codesign)
fi
compile() (
  # swiftc emits module metadata alongside the working directory with -g.
  # Use a per-target scratch directory outside the checkout and app bundle.
  mkdir -p "$out/Compiler/$1"
  cd "$out/Compiler/$1"
  xcrun --sdk "$platform" swiftc -sdk "$sdk" -swift-version 6 -parse-as-library \
    -target "$1" -module-cache-path "$out/$platform-cache" "${flags[@]}" \
    "$src/Project.swift" "$src/Draft.swift" "$src/AudioExport.swift" "$src/MIDIInput.swift" "$src/Editor.swift" "$src/Make.swift" \
    "${sources[@]}" -o "$2"
)
if [[ "$1" == universal ]]; then
  # swiftc collects the symbols before it deletes its temporary object files.
  root="$out/Universal"
  for cpu in arm64 x86_64; do
    mkdir -p "$root/Objects/$cpu"
    compile "$cpu-apple-macosx14.0" "$root/Objects/$cpu/TuneBuild"
    ditto "$root/Objects/$cpu/TuneBuild.dSYM" "$root/TuneBuild.dSYM"
  done
  xcrun lipo -create "$root/Objects/arm64/TuneBuild" "$root/Objects/x86_64/TuneBuild" -output "$binary/TuneBuild"
  symbols=TuneBuild.dSYM/Contents/Resources/DWARF/TuneBuild
  xcrun lipo -create "$root/Objects/arm64/$symbols" "$root/Objects/x86_64/$symbols" -output "$root/$symbols"
  xcrun strip -S "$binary/TuneBuild"
elif [[ "$1" == device ]]; then
  compile "$target" "$out/Device/TuneBuild"
  xcrun strip -S "$out/Device/TuneBuild" -o "$binary/TuneBuild"
else
  compile "$target" "$binary/TuneBuild"
fi
cp "$plist" "$bundle/Info.plist"
cp "$2" "$resources/Studio.html"
if [[ "$1" == universal || "$1" == device ]]; then
  plutil -replace CFBundleIdentifier -string "${TUNE_APP_ID:-build.tune.studio}" "$bundle/Info.plist"
  plutil -replace CFBundleVersion -string "${TUNE_BUILD:-2}" "$bundle/Info.plist"
  plutil -replace CFBundleShortVersionString -string "${TUNE_VERSION:-1.1}" "$bundle/Info.plist"
fi
if [[ "$1" == device ]]; then
  plutil -replace CFBundleSupportedPlatforms.0 -string iPhoneOS "$bundle/Info.plist"
  plutil -insert DTPlatformName -string iphoneos "$bundle/Info.plist"
  plutil -insert DTSDKName -string "iphoneos$(xcrun --sdk iphoneos --show-sdk-version)" "$bundle/Info.plist"
  plutil -insert DTSDKBuild -string "$(xcrun --sdk iphoneos --show-sdk-build-version)" "$bundle/Info.plist"
fi
if [[ "$1" == *check ]]; then
  plutil -replace CFBundleIdentifier -string build.tune.studio.check "$bundle/Info.plist"
  # The site checkout includes the sender. The standalone editor tests
  # the same typed contract without copying a site module into the app.
  if [[ -f "$src/../../src/studio-open.mjs" ]]; then
    cp "$src/../../src/studio-open.mjs" "$resources/StudioOpen.txt"
  elif [[ -f "$resources/StudioOpen.txt" ]]; then
    : > "$resources/StudioOpen.txt"
  fi
fi
if [[ "$1" != *check ]]; then
  icons="$out/icons-$platform"
  xcrun --sdk macosx swift -module-cache-path "$out/macosx-cache" "$src/AppIcon.swift" "$icons" "$platform"
  if [[ "$platform" == macosx ]]; then
    xcrun iconutil --convert icns --output "$resources/AppIcon.icns" "$icons/AppIcon.iconset"
    plutil -insert CFBundleIconFile -string AppIcon "$bundle/Info.plist"
  else
    xcrun actool "$icons/Assets.xcassets" --platform "$platform" --minimum-deployment-target 17.0 \
      --app-icon AppIcon --target-device iphone --target-device ipad --compile "$resources" \
      --output-partial-info-plist "$icons/icon.plist"
    /usr/libexec/PlistBuddy -c "Merge '$icons/icon.plist'" "$bundle/Info.plist"
  fi
fi
if [[ "$1" != device ]]; then
  # Seal the finished local bundle without a team key.
  codesign --force --sign - --timestamp=none "$app"
  codesign --verify --strict "$app"
fi
if [[ "$1" == check ]]; then
  "$binary/TuneBuild"
else
  echo "$app"
fi
