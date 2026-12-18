#!/bin/zsh
set -euo pipefail
cd "${0:A:h}"
out="${PWD:h}"
build="$(mktemp -d "${TMPDIR:-/tmp}/chentobuild.XXXXXXXX")"
app="$build/image/ChentoAI.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
cp Info.plist "$app/Info.plist"
cp Assets/chentoai.svg "$app/Resources/chentoai.svg"
sips -s format png -z 1024 1024 Assets/chentoai.svg --out "$app/Resources/BrandMark.png" >/dev/null
mkdir -p "$app/Resources/ModelMarks"
for mark in Assets/ModelMarks/*.svg; do
    name="${mark:t}"
    sips -s format png "$mark" --out "$app/Resources/ModelMarks/${name:r}.png" >/dev/null
done
cp Assets/ModelMarks/LICENSE "$app/Resources/ModelMarks/LICENSE"
cp Icon.swift.txt "$build/icon.swift"
swift -module-cache-path "$build/modules" "$build/icon.swift" "$build/ChentoAI.iconset" "$app/Resources/BrandMark.png"
iconutil -c icns "$build/ChentoAI.iconset" -o "$app/Resources/ChentoAI.icns"
swiftc -module-cache-path "$build/modules" API.swift Launch.swift ChentoAI.swift -o "$app/MacOS/ChentoAI"
codesign --force --sign - "$build/image/ChentoAI.app"
codesign --verify --strict "$build/image/ChentoAI.app"
ln -s /Applications "$build/image/Applications"
version=$(plutil -extract CFBundleShortVersionString raw Info.plist)
hdiutil create -quiet -volname "ChentoAI-$version" -srcfolder "$build/image" -format UDZO "$build/ChentoAI.dmg"
mv "$build/ChentoAI.dmg" "$out/ChentoAI-$version.dmg"
ditto "$build/image/ChentoAI.app" "$out/ChentoAI.app"
xattr -cr "$out/ChentoAI.app"
codesign --verify --strict "$out/ChentoAI.app"
rm -rf "$build"
echo "DMG: $out/ChentoAI-$version.dmg"
