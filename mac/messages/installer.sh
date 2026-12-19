#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
origin="${1:-}"
if [[ ! "$origin" =~ ^https://[a-zA-Z0-9.-]+$ ]]; then
  echo "Indique l’adresse HTTPS de SYLAS sans chemin ni barre finale." >&2
  exit 1
fi
root="$HOME/Library/Services"
target="$root/SYLAS Messages.app"
if [[ -e "$target" ]]; then echo "Le service existe déjà dans $root. Aucune modification."; exit 1; fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
bundle="$tmp/SYLAS Messages.app"
mkdir -p "$bundle/Contents/MacOS"
swiftc -swift-version 5 main.swift -o "$bundle/Contents/MacOS/SylasMessages"
cat > "$bundle/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>SylasMessages</string>
<key>CFBundleIdentifier</key><string>be.sylas.messages.service</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleName</key><string>SYLAS Messages</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>SylasOrigin</key><string>$origin</string>
<key>NSServices</key><array><dict>
<key>NSPortName</key><string>SYLAS Messages</string>
<key>NSMenuItem</key><dict><key>default</key><string>Partager avec SYLAS</string></dict>
<key>NSMessage</key><string>shareSelection</string>
<key>NSSendTypes</key><array><string>public.utf8-plain-text</string><string>NSStringPboardType</string></array>
</dict></array></dict></plist>
PLIST
plutil -lint "$bundle/Contents/Info.plist"
codesign --sign - "$bundle"
mkdir -p "$root"
mv "$bundle" "$target"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$target"
echo "Service installé. Sélectionne du texte puis choisis Services → Partager avec SYLAS."
