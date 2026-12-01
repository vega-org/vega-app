# The iOS port

I ported Vega’s existing React Native app to iPhone so the two platforms can share screens, provider extensions and playback controls. The unsigned IPA corresponds to this [source revision](https://github.com/Hardik-K6/vega-app/commit/f240b2065c954c1b7ef9fb858de0d89dfeb1d649).

## Playback on iPhone

**Dolby Vision and HDR work on iPhone.** I tested 2160p HEVC MKV playback. For compatible streams, AetherEngine opens the container and passes the compressed video to AVPlayer through a local stream. The playback route depends on the source, Dolby Vision profile and device.

The provider and playback failures I encountered also occur on Android. When investigating one, compare the same title and server on both devices. A provider can return several links with the same server name, so include the hostname and file extension in the report.

**Torrentio** is the iOS-specific limitation. Direct magnet and P2P streams require a torrent engine. The iOS port can pass an HTTP(S) media URL to its player. End-to-end Torrentio playback through a debrid service still needs verification.

## Where to start in the source

| Area | Entry point | Role |
| --- | --- | --- |
| App target | [Expo config plugin](plugins/with-ios-port.js) | Generates the iOS project and wires in native modules. |
| Playback | [Route selection](src/lib/player/iosPlaybackRoute.ts) · [Swift player bridge](native-src/playback-ios/VegaNativeVideo.swift) | Chooses the player route and connects native playback to the shared controls. |
| Files and downloads | [iOS filesystem adapter](src/platform/iosFiles.ts) · [native modules](native-src/ios) | Connects shared app code to iOS storage, file access and downloads. |
| Packaging | [Archive script](scripts/ios/build-unsigned.sh) | Produces an unsigned IPA for device signing. |

Start with the config plugin when integrating the port into upstream Vega. Native changes belong in the tracked source directories because prebuild regenerates the Xcode project.

[Device test plan](IOS_TEST_PLAN.md) · [Playback dependencies and credits](licenses/SOURCES.md) · [Original Vega project](https://github.com/vega-org/vega-app)
