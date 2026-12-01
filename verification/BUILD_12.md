# Vega iOS AVPlayer build 12

App 5.5.2 (12), minimum iOS 26.0. Unsigned; requires signing before installation.

- Source commit: `0fc9e1e6bb7fa86d867d3224685a78c993026c12`
- Workflow: https://github.com/Hardik-K6/vega-app/actions/runs/46264851970
- IPA bytes: 32,923,560
- IPA SHA-256: `c9ae20351fba5ab1e35f861966647b99c4a4c1e134f8fdeaa6f102daaba0b63a`

Passed: 19 React player regression tests; 22 storage/download adapter tests; production iOS TypeScript checking and JavaScript export; Swift native-policy tests; 6 artifact-verifier regression tests; Xcode release archive; packaged native-player/framework/license checks; local source-commit, bundle, executable and IPA integrity checks. AVPlayerSession and native pickVideo markers are present in the delivered package.

The separate checks-only run 11 produced no IPA. The final build reran the checks on its exact source revision.

Reviewed GSPlayer, Yattee and VLC iOS implementation patterns before packaging. See [review](OPEN_SOURCE_PLAYER_REVIEW.md) and [preflight](AVPLAYER_PREFLIGHT.md).

Physical iPhone stream playback, local picker permissions, PiP, HDR/Dolby Vision output and provider availability remain unverified. Automated tests use mocked native boundaries; successful compilation and package checks are not device certification.
