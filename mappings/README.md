# Anime episode mappings

The source is [AniBridge v3](https://github.com/anibridge/anibridge-mappings/releases/tag/v3).
See [the upstream license](LICENSE-AniBridge) and [its source list](https://github.com/anibridge/anibridge-mappings#data-sources).
This index contains identifiers and episode ranges only.

Run `python mappings/generate.py` from the app repository to regenerate both files.
The scheduled workflow runs at 03:17 UTC on main. It needs permission to push
to main. It commits a changed database first, pins its commit in the manifest,
then pushes both commits together. A concurrent push fails safely without a force push.
The initial manifest can use main until the first automated refresh.

Vega checks https://cdn.jsdelivr.net/gh/vega-org/vega-app@main/mappings/manifest.json
on launch or foreground after 24 hours with an anime account connected.
The client verifies the compressed SHA-256, schema, row count and SQLite integrity
before replacing its last working offline copy. A checksum guards against corrupt
or stale downloads. The repository and CDN are trusted for publication.

The primary key starts with the source database, source ID and season.
Movies use season -1. Season zero means specials. The app uses TMDB numbering
for series, resolving IMDb show IDs via TMDB where possible. TVDB rows are
retained for explicitly TVDB-numbered clients. Never infer TVDB numbering from a TMDB ID.
Overlapping or missing ranges, specials and episode ratios require review.
The app leaves Trakt season and episode numbers unchanged.

The first client release needs a native build with expo-sqlite. Subsequent data
updates do not require an APK, an OTA update or a GitHub release.
