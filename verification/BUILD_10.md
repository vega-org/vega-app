# Vega iOS build 10 verification

- Workflow: https://github.com/Hardik-K6/vega-app/actions/runs/46259759258
- Source: ac10287d8d17c189a816e0e7a1745304337e73d0
- App: 5.5.2, build 10, org.vega.ios, minimum iOS 26.0.
- IPA SHA-256: 10179b6af8f37a47264faf6353f9629c9ec5d79b3f2654a5a0facecb78f64b7b
- Delivered filename: Vega-iOS-HDR-build-10-unsigned.ipa (32,919,150 bytes).

Xcode archive and packaged-artifact verification passed. The downloaded artifact
matched GitHub's digest; local IPA identity, payload hashes, framework minimum
versions, native bridge, AetherEngine, dynamic FFmpeg libraries and license
resources passed verification. The iOS adapter suite has 22 passing tests.

Build 8 exposed Expo's nested Xcode -quiet false failure. Build 9 archived but
correctly failed the framework/app minimum OS check. Both were corrected in
build 10; checks were retained.

This is an unsigned device-test candidate. Physical-device playback, HDR output,
controls, PiP and background/foreground behavior remain unverified. Native HDR
and Dolby Vision are limited by device, OS, container and profile support.
Profile 7 conversion discards the FEL enhancement layer; this is not universal
lossless Dolby Vision playback. Provider network failures remain separate.
