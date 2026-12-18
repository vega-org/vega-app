# VEGA phone UI source record

This local Expo module uses [BitChord at 1189e6a](https://github.com/rsmp15/BitChord/tree/1189e6a566c9181111205f26a983f7984f9393ea). The original authors retain their copyrights. See GPL-3.0.txt.

- The full file `sharedUi/src/jvmSharedMain/kotlin/com/music/bitchord/ui/icons/BitChordIcons.kt` is copied under `android/src/main/java`.
- `app/src/main/java/com/music/bitchord/ui/screens/SettingsSheet.kt` contributes lines 2279–2286, 2376–2524 and 2579–2601 to SettingsRows.kt. ChromeModule.kt also includes the switch from lines 2568–2575 and the two color schemes and type sizes from ui/theme/Theme.kt. Imports are scoped to the retained declarations. The VEGA adapter supplies the route labels and actions.
- `app/src/main/java/com/music/bitchord/ui/components/LiquidGlass.kt` contributes the support check, sizing and color constants, lightweightLiquidGlass and liquidGlassRim. The upstream file credits EchoMusicApp/Echo-Music, GPLv3. The VEGA renderer keeps Expo's live blur target for React Native content.
- The highlight renderer and its dependencies under `backdrop` are copied from the same components directory. Original source headers credit Kyant0/backdrop v2.0.0, copyright 2025 Kyant0. See Apache-2.0.txt.
- ChromeModule.kt and the Expo module configuration bind these declarations to VEGA. The application uses Android system typography. No music services, sample movie artwork or font files are bundled by this module.

The parent repository has a separate PolyForm Noncommercial license. Review the distribution terms or obtain appropriate permissions before distributing a combined build. No relicensing of the parent repository is implied.
