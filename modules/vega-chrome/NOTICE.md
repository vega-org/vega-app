# VEGA phone UI source record

This local Expo module uses [BitChord at 1189e6a](https://github.com/rsmp15/BitChord/tree/1189e6a566c9181111205f26a983f7984f9393ea). The original authors retain their copyrights. See GPL-3.0.txt.

- The full file `sharedUi/src/jvmSharedMain/kotlin/com/music/bitchord/ui/icons/BitChordIcons.kt` is copied under `android/src/main/java`.
- `app/src/main/java/com/music/bitchord/ui/screens/SettingsSheet.kt` contributes lines 2279–2286, 2376–2524 and 2579–2601 to SettingsRows.kt. ChromeModule.kt also includes the two color schemes and type sizes from ui/theme/Theme.kt. Imports are scoped to the retained declarations. The VEGA adapter supplies the route labels and actions.
- The complete [LiquidGlass.kt](https://github.com/kushagrasinghx/BitChord/blob/7fea3d11b6e76d142ff78ce36fd24034c820cac0/app/src/main/java/com/music/bitchord/ui/components/LiquidGlass.kt) and accompanying backdrop sources are copied from upstream BitChord. The file credits EchoMusicApp/Echo-Music, GPLv3. VegaBackdrop and VegaLayer supply the Expo BlurTarget display list on Android 12+. AppSettings supplies the two default rendering flags.
- The switch and settings glyphs are from [upstream BitChord 1.11.1](https://github.com/kushagrasinghx/BitChord/tree/99f43f42ae37dedf3f5f021b1ede437662198f7b/app/src/main/java/com/music/bitchord/ui). The component in components/IosSwitch.kt delegates haptics to VEGA. The selected declarations and canvas code from icons/SfIcons.kt use [Jetpack SF Symbols 1.1.1](https://github.com/cosmictaserdev-creator/Jetpack_SF_Symbols/tree/f2d22ed50937183de95b6e356e30ed2841e136ad) under symbols. See SF-Symbols-LICENSE.txt. SettingsRows.kt uses the upstream Chevron.
- The highlight renderer and its dependencies under `backdrop` are copied from the same components directory. Original source headers credit Kyant0/backdrop v2.0.0, copyright 2025 Kyant0. See Apache-2.0.txt.
- ChromeModule.kt and the Expo module configuration bind these declarations to VEGA. The application uses Android system typography. No music services, sample movie artwork or font files are bundled by this module.

The parent repository has a separate Vega Noncommercial Share-Alike License 1.0. Review the distribution terms or obtain appropriate permissions before distributing a combined build. No relicensing of the parent repository is implied.
