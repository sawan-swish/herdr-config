#!/bin/sh
# Builds ~/Applications/Herdr Notch.app from HerdrNotch.swift and (re)starts it.
set -e
cd "$(dirname "$0")"
APP="$HOME/Applications/Herdr Notch.app"
mkdir -p "$APP/Contents/MacOS"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Herdr Notch</string>
  <key>CFBundleIdentifier</key><string>local.herdr.notch</string>
  <key>CFBundleExecutable</key><string>HerdrNotch</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
PLIST
swiftc -O -swift-version 6 -parse-as-library HerdrNotch.swift -o "$APP/Contents/MacOS/HerdrNotch"
codesign --force --sign - "$APP" >/dev/null 2>&1 || true
# Started at login by ~/Library/LaunchAgents/local.herdr.notch.plist; restart it there so only one copy runs.
launchctl kickstart -k "gui/$(id -u)/local.herdr.notch" 2>/dev/null || { pkill -x HerdrNotch 2>/dev/null || true; open "$APP"; }
