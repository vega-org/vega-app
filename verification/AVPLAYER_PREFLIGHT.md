# AVPlayer migration review

The build-10 crash occurred when Reanimated tried to resolve the imperative player control object as a React host view during cleanup. The iOS surface now bypasses that wrapper; its surrounding native View still handles zoom. Android retains its animated video surface.

## Playback routes

- Standard and opaque media URLs, local native-compatible files, bundled assets and FairPlay use react-native-video 6.19.2's AVPlayer/AVPlayerLayer implementation directly.
- Known non-native containers and external subtitles use the existing Aether container/subtitle compatibility path. Compatible media is fed to AVPlayer; the compatibility engine can use another renderer for unsupported codecs. This is not a claim that every source has native Dolby Vision output.
- An opaque URL may move to compatibility once on an explicit AVFoundation unsupported-format/decode error before playback loads. HTTP, TLS, DNS, generic resource, DRM and mid-playback errors retain normal error handling.
- Headers, resume positions and native control refs are retained. New URL/credentials/start position resets the session. Late load/error/progress callbacks from a disposed direct session are ignored.
- Adding external subtitles switches to compatibility at the current position. Compatibility metadata-only updates do not reload media; subtitle changes retain the current time.

## Additional corrections

- Native track selection uses zero-based UI ordinals and accepts string subtitle indices as well as numeric audio indices.
- Compatibility progress/seek/load events update getCurrentPosition; playback-rate events reach transport controls.
- Obsolete PiP controllers are cleared when the compatibility route loses its AVPlayer layer.
- Native initialization errors are reported after event wiring; clearing a source stops playback.
- NSError codes and domains survive AVPlayer preparation failures, including unsupported-format errors.
- Audio/subtitle delay controls are shown only on a route that implements them.
- Android subtitle background opacity is no longer interpreted as hiding native iOS captions. Unsupported custom subtitle styling controls are hidden in the iOS player editor.
- Native HDR rendering remains owned by AVFoundation. No direct-route HDR badge is inferred from a filename, resolution or device capability.

## Verification

Checks-only workflow: https://github.com/Hardik-K6/vega-app/actions/runs/46264077343

Completed gates: iOS TypeScript check; React player lifecycle tests against mocked native boundaries; Swift Foundation tests for production media/track policy; 22 adapter tests; 6 IPA verification regression tests. Production iOS export and project generation also passed in that checks-only run. Caption-visibility and compatibility-disposal regressions were added afterward and must pass the final gate. The final workflow reruns tests on its exact commit before native compilation and packaging.

Lifecycle coverage includes mount/unmount, repeated open/close, native command refs, source/header propagation, source switching, stale callbacks, one-shot fallback, DNS/TLS/network errors, FairPlay/bundled assets, preserving playback time when adding subtitles, and native caption visibility.

## Limits and device acceptance

Mocks do not decode media or exercise UIKit/AVFoundation. No physical iPhone playback or HDR output has been verified by this review. Native compilation and archive inspection are additional gates, not substitutes for device testing.

Device acceptance: play a known-good HLS and MP4; seek/pause/resume; rapidly switch servers and leave/reopen playback; switch audio/subtitle tracks; add/remove external subtitles; enter/exit PiP and background/foreground; verify a compatible HDR10 and Dolby Vision sample against an established native player. Provider availability, expired URLs and unsupported Dolby Vision profiles remain source-dependent.

Open-source implementation comparison and follow-up changes: [OPEN_SOURCE_PLAYER_REVIEW.md](OPEN_SOURCE_PLAYER_REVIEW.md).
