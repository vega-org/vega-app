# iOS acceptance test plan

Status: **not executed on a simulator or device**. This checklist describes release verification; it does not assert that these actions work. Use an installed native build, not Expo Go, and streams you have permission to use. Record build hash, device/iOS version, provider/version, result and logs for each case. Do not include tokens in shared diagnostics.

| Screen / feature | Actions and expected result |
| --- | --- |
| First launch | Accept/dismiss startup notice; deny then allow notifications; load app without native-module errors; relaunch |
| Home / navigation | Open every tab, carousel card, toolbar menu, search shortcut; back navigation and restored state are correct |
| Sources / providers | Add valid/invalid repository, cancel dialog, authenticate privately, install/update/remove extension, enable/disable/reorder; errors are visible and retry works |
| Provider browser | Fetch HTML/JSON/binary bodies, cancellation, redirects with cookies, header-dependent streams; reject invalid URLs; test sandbox reload and a provider error |
| Search | Enter/submit/clear query, dismiss keyboard, filter/sort, paginate, cancel and retry; results open correct details |
| Details / episodes | Expand overview, trailer, select season, select server/quality, follow/unfollow, add/remove collections, watchlist, resume and next episode |
| Player | Play/pause, scrub, thumbnails, skip/double tap, next/previous, speed, sleep timer, zoom/aspect, audio/subtitle selection, subtitle size/timing, lock/unlock, exit; retry malformed media |
| Player lifecycle | Portrait/landscape lock, silent switch, headphones, interruptions, background/lock screen controls, PiP enter/return/close, end of media; watch progress persists |
| Playback formats | MP4/H.264, HEVC, supported HDR, HLS variants with audio/text; separately record unsupported MKV/DASH/codecs without claiming parity |
| HTTP download | Start/pause/resume/cancel/retry, queue/start-now/concurrency, same-named files, low storage, 403/404, Wi-Fi loss, expired resume token, background and process restart |
| HLS download | Start/pause/resume/cancel, variant behavior, native package persistence, finish while backgrounded, relaunch, airplane-mode playback, deletion; never expect an exported MP4 |
| Downloaded content | Open item, episode playback, select/multiselect, delete/cancel delete, missing-file handling, title refresh and remove missing entries |
| Local files | Pick local/iCloud/USB folder, browse, import from Files, cancel picker, revoked folder access, relaunch/update bookmark restoration, file share/open-in |
| Backup | Export through Files, cancel export, import backup, invalid JSON, Android backup with SAF path, round-trip collections/history/settings |
| Folder sync | Enable/disable, publish/refresh, two-device conflict, renamed/missing folder, file-provider offline/permissions, existing manifest replacement, missing remote video |
| External apps | VLC, Infuse, neither installed, chooser cancel, share-sheet cancel; preserve full URL; refuse header-dependent links with clear message |
| Notifications | Permission denied/allowed, foreground/background/terminated taps, paused download resume/cancel, completion, new episodes; no progress spam |
| Cast | Discover/connect/disconnect/stop Google Cast with a direct compatible URL; test denied Local Network permission and receiver loss; AirPlay route/return |
| Vega Cast / DLNA | Record unavailable local proxy/remux/DLNA paths as failed parity requirements; do not mark them passed because a notice is shown |
| Settings | Every visible switch, slider, choice dialog, reset, theme preview, cache clear, logs export/clear, backup and About links; persist values after restart |
| Accessibility / layout | VoiceOver labels/actions, slider increments, disabled controls, Dynamic Type, keyboard, safe areas, landscape, small iPhone and iPad modal/popover placement |
| Unsupported feature paths | Torrent, native network engines, background schedules, parallel ranges, volume boost and ambient effects remain release blockers for full parity |

Pass criterion for “every button”: inventory all reachable interactive controls in the built iOS UI, exercise each state (success, cancel, error, disabled), record evidence, and resolve missing platform features. The local source-graph scan and adapter tests are insufficient for this criterion.
