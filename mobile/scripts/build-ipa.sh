#!/bin/bash
# Local Mac build → unsigned IPA for Sideloadly/AltStore.
# Usage: bash scripts/build-ipa.sh   (from the mobile/ directory)
set -euo pipefail

cd "$(dirname "$0")/.."

npm ci
npm run build
npx cap add ios
npx cap sync ios

# ATS patch so plain-http LAN hosts work
PLIST=ios/App/App/Info.plist
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity dict" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :NSLocalNetworkUsageDescription string 'Polaris connects to your music host on the local network.'" "$PLIST" 2>/dev/null || true

(cd ios/App && pod install)

xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration Release -sdk iphoneos \
  -archivePath build/PolarisRemote.xcarchive \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO archive

mkdir -p build/Payload
cp -r "build/PolarisRemote.xcarchive/Products/Applications/Polaris Remote.app" build/Payload/
(cd build && zip -qr PolarisRemote-unsigned.ipa Payload)

echo "IPA: build/PolarisRemote-unsigned.ipa"
echo "Install on device: Sideloadly (Windows/Mac) or AltStore — they re-sign it with your free Apple ID."
