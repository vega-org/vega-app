# iOS playback fix candidate

The reported AVFoundation -11828 error followed three MKV links from 4khdHub.
Build 7 sent those containers directly to AVPlayer. This change adds a native
AetherEngine 7.77.0 bridge: it opens the container, copies compatible compressed
tracks into local fragmented MP4/HLS, and renders them with Apple's AVPlayer.
Unsupported codecs may use the engine's software route. No source credentials or
provider log files are committed.

## HDR and Dolby Vision

- Native AVPlayer rendering for compatible HDR10, HLG, HDR10+ and Dolby Vision.
- Metadata and compressed video are preserved on the native remux route; no
  application tone-map or SDR conversion is enabled.
- Dolby Vision handling is automatic and depends on the device, OS and profile.
  Apple's iOS 27 adds Profile 8.1 support. The engine reports the source profile,
  effective format, route and any profile conversion in diagnostics.
- Profile 7 is converted to single-layer Profile 8.1 by the engine. Its full FEL
  enhancement layer is NOT retained. This build is not universal lossless Dolby
  Vision support. Optional dual-layer/pixel-reconstruction components are off.
- The badge requires a native route, an HDR format reported by the engine and
  iOS HDR eligibility. It is not a photometric measurement of display output.
- FairPlay sources retain react-native-video's AVFoundation player.
- Minimum iOS 26; native builds use the upstream-supported Xcode 27 runner.

## Controls and fixes

The bridge implements play/pause, seek, speed, volume, audio/subtitle selection,
external subtitle loading, text/bitmap captions, background audio and native-route
PiP. Basic inline text subtitles are rendered as plain text; authored ASS styling
and precise bitmap placement for cropped sources require further device work.
Native PiP/AirPlay subtitle timing is owned by Apple and does not apply inline delay.
Software-route PiP is not yet bridged and reports that it is unavailable.

Default Downloads is created before directory reads and restored after sandbox
moves. Missing user-selected folders are not silently recreated. Native errors
are always logged, including domain/code/reason. Log URLs and sensitive fields
are redacted before they are saved.

## Validation required on device

1. Known SDR H.264 MP4 and H.264/E-AC-3 MKV; HTTP and local files.
2. Original failing source, fresh signed links, range seeks and audio switches.
3. HDR10 and HLG; Dolby Vision profiles 5, 8.4, and 8.1 on iOS 27.
4. Profile 7 conversion: verify output and disclose lost FEL detail.
5. Text/PGS subtitles, delays, PiP, background/foreground and rapid server changes.
6. Clean install without Downloads; revoked external-folder access.

A passing archive verifies compilation and packaging only. HDR brightness, Dolby
Vision output and playback reliability cannot be certified without an iPhone.

Engine and dependency sources: licenses/SOURCES.md.

## Build 8 findings

The native playback bridge compiled with Xcode 27.1. The archive failed on an
ExpoModulesJSI nested-build diagnostic: "exit code 0 but produced no further
output". The build now removes the nested command's `-quiet` flag following
https://github.com/expo/expo/issues/50311. Compiler diagnostics, exit status and
all packaging verification remain enabled. A successful rebuild is still required.

## Build 9 findings

Xcode archived successfully and verified the native bridge and FFmpeg packaging.
Final artifact validation correctly rejected the iOS 18 app minimum: the pinned
FFmpegBuild 3.19.3 device frameworks declare iOS 26.0. The app now declares iOS 26
to match its binaries. No dependency metadata or compatibility checks were lowered.
