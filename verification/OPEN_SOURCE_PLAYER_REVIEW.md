# Open-source iOS playback review

Reviewed source code on 29 November 2026, before the AVPlayer release archive. These projects were used to check design and failure handling; their playback engines were not added to Vega.

| Project / source reviewed | Observed implementation | Application to Vega |
| --- | --- | --- |
| [GSPlayer, VideoPlayerView](https://github.com/wxxsw/GSPlayer/blob/3651b4ec039d6c6be2b7b2f0c99fe3cb74732b99/GSPlayer/Classes/View/VideoPlayerView.swift) and [VideoDownloaderHandler](https://github.com/wxxsw/GSPlayer/blob/3651b4ec039d6c6be2b7b2f0c99fe3cb74732b99/GSPlayer/Classes/Download/VideoDownloaderHandler.swift) | Separates the AVPlayer view from resource loading; cancels old seeks/asset loading; resource requests include byte ranges and supplied HTTP headers. | Keep direct AVPlayer HTTP handling and provider headers. Cancel pending native operations when the view closes. Do not add a second caching layer merely to change engines. |
| [Yattee, DirectMediaProbe](https://github.com/yattee/yattee/blob/10ea2798eee437b70cb4670a0d1ec2763d52596b/Yattee/Services/Player/DirectMediaProbe.swift) and [MPVBackend](https://github.com/yattee/yattee/blob/10ea2798eee437b70cb4670a0d1ec2763d52596b/Yattee/Services/Player/MPVBackend.swift) | Classifies media using response headers and a bounded byte sniff when needed; uses a load identity to abandon obsolete asynchronous loads and retries. This version uses MPV, not AVPlayer. | Validate one-shot format fallback and source-generation guards. Extend disposed-session event/command tests to the compatibility wrapper. A future diagnostic media probe must accept HEAD failures and preserve headers; no new blocking probe is added here. |
| [VLC iOS, VLCPlaybackService](https://github.com/videolan/vlc-ios/blob/f5be42843fee6a8c8e31b78be40c3261b3d75c9f/Sources/Playback/Control/VLCPlaybackService.m) | Keeps opened external local URLs during playback, releases security-scoped access on stop/deallocation, and treats an intentional session restart differently from playback failure. | Open selected iOS videos through Vega's native document picker, retain scope/bookmark, and avoid copying large files into temporary storage. Vega's existing app-lifetime bookmark owner releases scopes on replacement/deinit. |

## Changes prompted by this comparison

1. AVPlayer teardown invalidates in-flight setup, cancels pending seeks and cancels asset loading before releasing the player.
2. Compatibility callbacks and retained command handles are inert after unmount, with a React regression test.
3. The local-video picker now creates and retains an iOS bookmark while the picker grant is active. The earlier Expo open-in-place path had only Android persistable-permission handling afterward. App-owned files remain usable when no security scope is required.

## Conclusions and limits

Direct AVPlayer remains the primary route for native-compatible media. MKV and subtitle compatibility is a separate concern. Neither a familiar player name nor a hardware-decoding setting proves correct Dolby Vision dynamic-metadata output.

Headers, byte ranges, valid media responses, valid local access and lifecycle handling all matter. A download webpage, unavailable source, TLS error or unsupported profile remains a separate failure from the React ref crash. Network/provider and physical-device playback are not verified by this source review.
