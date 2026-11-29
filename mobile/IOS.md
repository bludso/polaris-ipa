# Polaris Remote — iOS Build

The iOS app is the same Capacitor project, same source, same dist.
It needs a Mac (Xcode 15+). One-time setup, then one command per build.

## One-time (on a Mac)

1. Install Xcode from the App Store, open it once, accept the license.
2. Install CocoaPods:
   ```
   sudo gem install cocoapods
   ```
3. Copy the `mobile/` folder to the Mac (git, AirDrop, USB — whatever).
4. In `mobile/`:
   ```
   npm install
   npm run build
   npx cap add ios
   npx cap sync ios
   ```
5. Patch ATS so plain-HTTP LAN URLs work. In
   `ios/App/App/Info.plist`, inside the `<dict>`, add:
   ```xml
   <key>NSAppTransportSecurity</key>
   <dict>
     <key>NSAllowsArbitraryLoads</key>
     <true/>
   </dict>
   <key>NSLocalNetworkUsageDescription</key>
   <string>Polaris connects to your music host on the local network.</string>
   ```

## Build

- Simulator / your own device:
  ```
  cd ios/App && pod install && cd ../..
  npx cap open ios
  ```
  Xcode opens. Pick your device, hit Run. Done.

- Free Apple ID (no paid developer account): sign into Xcode
  (Settings → Accounts), set the team on the App target, and Xcode
  handles a 7-day personal provisioning profile. Re-run once a week.

- IPA for TestFlight/App Store: requires the $99/yr developer program.
  Product → Archive → Distribute.

## IPA without a Mac nearby (CI)

`.github/workflows/ios.yml` builds an unsigned IPA on a GitHub macOS
runner. Push the repo (including `mobile/`) to GitHub, then run the
workflow (Actions → Build iOS IPA → Run workflow) or push a `v*` tag.
The artifact `PolarisRemote-unsigned.ipa` downloads from the run page.

- Install it on the iPhone from Windows: Sideloadly (or AltStore) —
  both re-sign the unsigned IPA with a free Apple ID and push it over
  USB. Free accounts re-sign weekly.
- Local Mac equivalent, one command: `bash scripts/build-ipa.sh`
  → `build/PolarisRemote-unsigned.ipa`.
- Signed builds (TestFlight): add the cert/provisioning secrets named
  in the workflow comments; requires the paid program.

## Notes

- tunnel URL from the desktop Rooms tab (`https://*.trycloudflare.com`)
  works over the internet; a LAN URL (`http://192.168.x.x:port`) works
  on the same Wi-Fi. Both go in the connect screen with the room code.
- HTTPS tunnel URLs need no ATS exception; the arbitrary-loads flag is
  only for plain-HTTP LAN hosts.
- Rebuild after source changes: `npm run build && npx cap sync ios`.
