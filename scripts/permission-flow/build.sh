#!/bin/bash
# Build only the AppKit guide and its Settings links. No Swift package plugins
# or downloaded executables run here. An existing pinned git clone can be
# supplied as PERMISSION_FLOW_SOURCE for offline builds.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
revision=270f20ddac2c998783a046f6d55f4a806a4ef95b
output=${1:?output directory}
work=$(mktemp -d -t cloakfox-permission-flow)
trap 'rm -rf "$work"' EXIT
source_dir=${PERMISSION_FLOW_SOURCE:-"$work/upstream"}
if [[ -z ${PERMISSION_FLOW_SOURCE:-} ]]; then
  git init -q "$source_dir"
  git -C "$source_dir" fetch --quiet --depth=1 https://github.com/jaywcjlove/PermissionFlow.git "$revision"
fi
git -C "$source_dir" archive "$revision" Sources/PermissionFlow Sources/SystemSettingsKit LICENSE | tar -xf - -C "$work"
patch -d "$work" -p1 < "$here/compact-panel.diff"
arch=${2:-$(uname -m)}
[[ "$arch" == aarch64 ]] && arch=arm64
flags=(-swift-version 6 -target "$arch-apple-macosx13.0" -O -whole-module-optimization -parse-as-library)
xcrun swiftc "${flags[@]}" -module-name SystemSettingsKit -emit-module -emit-module-path "$work/SystemSettingsKit.swiftmodule" \
  -emit-object "$work"/Sources/SystemSettingsKit/*.swift -o "$work/Settings.o"
guide="$work/Sources/PermissionFlow"
sources=(
  "$guide"/PermissionFlow{Configuration,Controller,Localizer,Pane,Resources}.swift
  "$guide"/Tracking/SettingsWindowTracker.swift "$guide"/UI/{AppDropArea,FloatingDropPanel}.swift
  "$here"/{PermissionFlowPanelView,ScreenRecording}.swift
)
if [[ ${3:-} == test ]]; then
  app="$output/DropTest.app/Contents"
  mkdir -p "$app/MacOS"
  cat > "$app/Info.plist" <<'PLIST'
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.mozilla.cloakfox.localdroptest</string>
<key>CFBundleExecutable</key><string>DropTest</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
  xcrun swiftc "${flags[@]}" -module-name DropTest -I "$work" "$work/Settings.o" \
    "${sources[@]}" \
    "$here/../../tests/fingerprint/PermissionFlowDropTest.swift" -o "$app/MacOS/DropTest"
  codesign --force --sign - "$output/DropTest.app"
  exit 0
fi
lib=libCloakfoxPermissionFlow.dylib
xcrun swiftc "${flags[@]}" -module-name CloakfoxPermissionFlow -I "$work" "$work/Settings.o" \
  "${sources[@]}" \
  -emit-library -Xlinker -install_name -Xlinker "@rpath/$lib" -o "$work/$lib"
codesign --force --sign - "$work/$lib"
mkdir -p "$output"
cp "$work/$lib" "$work/LICENSE" "$output/"
