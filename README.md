![vega-high-resolution-logo-transparent](https://github.com/Zenda-Cross/vega-app/assets/143804558/b2eb446f-8e7f-4800-81e1-3320c82f33de)

# Vega-App
Android app for streaming and casting media.

## Android redesign preview

VEGA Preview 5.8.0 build 237 introduces a redesigned Android phone interface. Install the [signed ARM64 APK](https://expo.dev/artifacts/eas/V8VAwN5Jyat196EtAd__eXfSM8xfrTtvGxuNgUT1eHc.apk) or view the [EAS build](https://expo.dev/accounts/mr.rsmp/projects/vega-preview/builds/03f895d9-a329-4efa-a7c9-46e0ec3b22e4). The preview uses package `com.vega.preview`.

### What changed

- **Home and navigation** feature a taller hero, artwork-only poster cards, and a floating dock. Open Settings from the profile button.
- **Title details and offline viewing** include a season picker, episode actions, a download grid with quality and language controls when available, and a Downloads list grouped by show.
- **Settings and player controls** use BitChord switches across playback, network, metadata, plugin, and Cast settings. The Android Expo module also provides the BitChord glass effect.
- **Plugins** has an installed-provider strip, a searchable catalog, and per-plugin management actions. Choose **Install MovieBox Web** during setup or open **Profile → Provider Manager**.
- **App identity** uses the new full-color VEGA artwork for the default Android launcher icon and splash screen. Alternate launcher colors are available in Appearance.

### Emulator screenshots

#### Home, settings and search (build 237)

| Home | Search | Plugins |
| --- | --- | --- |
| <img src="docs/android-preview/home.png" width="210" alt="VEGA home and floating navigation"> | <img src="docs/android-preview/search.png" width="210" alt="Search with a three-column poster grid"> | <img src="docs/android-preview/plugins.png" width="210" alt="Plugin catalog and installed providers"> |

| Settings | Player switch | Network switches |
| --- | --- | --- |
| <img src="docs/android-preview/settings.png" width="210" alt="Grouped settings and active provider"> | <img src="docs/android-preview/player-switch.png" width="210" alt="BitChord switch in player settings"> | <img src="docs/android-preview/network-switches.png" width="210" alt="BitChord switches in network settings"> |

| MovieBox Web installed | Expanded search filters | Results sorted A to Z |
| --- | --- | --- |
| <img src="docs/android-preview/installed-provider.png" width="210" alt="MovieBox Web installed"> | <img src="docs/android-preview/filters.png" width="210" alt="Expanded search filters"> | <img src="docs/android-preview/sorted-results.png" width="210" alt="Results sorted A to Z"> |

[View the splash screen](docs/android-preview/splash.png).

#### Plugin and episode controls (build 235)

These captures use a test catalog and a short sample clip for offline playback.

| Plugin search | Provider actions | Season menu |
| --- | --- | --- |
| <img src="docs/android-preview/plugin-search.png" width="210" alt="Plugin search"> | <img src="docs/android-preview/plugin-actions.png" width="210" alt="Provider actions"> | <img src="docs/android-preview/season-menu.png" width="210" alt="Season menu"> |

| Series details | Episode picker | Saved episodes |
| --- | --- | --- |
| <img src="docs/android-preview/series.png" width="210" alt="Series details and season picker"> | <img src="docs/android-preview/episode-picker.png" width="210" alt="Episode download grid"> | <img src="docs/android-preview/downloads.png" width="210" alt="Downloaded episodes grouped by season"> |

| Episode actions | Offline player |
| --- | --- |
| <img src="docs/android-preview/episode-actions.png" width="190" alt="Episode download, watched status and sharing options"> | <img src="docs/android-preview/offline-player.png" width="510" alt="Landscape playback with seek, speed, audio and subtitle controls"> |

### Search filters

Empty Search displays a poster grid. Submit a keyword with the keyboard's Search key to open results. Type, Genre, and Provider appear when the results supply multiple choices. **More Filters +** can expose Language, Region, and Released. Provider filters select installed plugins. Streaming-platform filters and filtering before a search are outside this preview.

### Verification and scope

Build 237 passed TypeScript and 1,718 automated tests. The signed APK was installed on an Android 16 emulator to verify the launcher and splash artwork, MovieBox Web search, and the updated player and network switches. The earlier preview builds also exercised provider installation, episode downloads, and offline sample playback. Windows and web are separate clients and are outside this PR.

To reproduce the preview with an authorized EAS project and Android credentials, run `npx eas-cli build --platform android --profile preview`. The checked-in profile produces an ARM64 APK. See the [native module credits and licenses](modules/vega-chrome/NOTICE.md) for BitChord source attribution.

### Features
- Stream and Download.
- Cast support: Google Cast/DLNA with custom remuxer supports embedded audio and sub track change support.
- WatchList.
- External player and Downloader support.
- Sync with desktop app
- Create custom plugins.
<br>

[![Discord](https://custom-icon-badges.demolab.com/badge/-Join_Discord-6567a5?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/cr42m6maWy)

___

## Download ![GitHub Downloads (all assets, all releases)](https://img.shields.io/github/downloads/vega-org/vega-app/total?link=https%3A%2F%2Fgithub.com%2Fvega-org%2Fvega-app%2Freleases&label=Github%20Downloads)
<!-- > <sub>Download Universal version if you are confused about armeabi-v7a or arm64-v8a or follow this guide https://vega.8man.in/guide/.</sub> -->

<a href="https://play.google.com/store/apps/details?id=vega.app">
  <img src="https://appure.io/badges/playstore/en.svg" width="200" alt="Get it on Google Play">
</a>

[![Download Apk](https://custom-icon-badges.demolab.com/badge/-Download_From_Github-black?style=for-the-badge&logo=download&logoColor=white)](https://github.com/vega-org/vega-app/releases/latest)

[![Download Apk](https://custom-icon-badges.demolab.com/badge/-Website-tomato?style=for-the-badge&logo=download&logoColor=white)](https://vega-app.in/#mobile)

## Vega for Desktop 
https://github.com/vega-org/vega-desktop

## Vega for Web
https://web.vega-app.in


<br>

##
<!--  ![Screenshots](https://github.com/user-attachments/assets/b86af756-e66e-4ae7-b2af-61b25cfd8d4e) -->
<!-- <img width="2712" height="1220" alt="Screenshot_2026-08-11-20-07-17-817_com vega" src="https://github.com/user-attachments/assets/e7de4085-fcb1-4504-92e3-a4f011adc879" />  -->
<img width="2712" height="1220" alt="Local File Episode List" src="https://github.com/user-attachments/assets/a4db2edf-90ac-4822-ad64-cb26234cf2bf" />


Play any local or remote video
<!-- <img width="2946" height="1324" alt="Untitled design" src="https://github.com/user-attachments/assets/76b6adee-861d-4cc9-88c7-d029d0ab2137" /> -->



___

## Stack
<p align="left">
     
[![React-Native](https://custom-icon-badges.demolab.com/badge/-React_Native-287aad?style=for-the-badge&logo=react&logoColor=white)](https://reactnative.dev/)
[![TypeScript](https://custom-icon-badges.demolab.com/badge/Typescript-3078C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![NativeWind](https://custom-icon-badges.demolab.com/badge/Native_Wind-0CA6E9?style=for-the-badge&logo=tailwind&logoColor=white)](https://www.nativewind.dev/)
[![React-Navigation](https://custom-icon-badges.demolab.com/badge/React_Navigation-6838d9?style=for-the-badge&logo=menu&logoColor=white)](https://reactnavigation.org/)
[![Expo-Modules](https://custom-icon-badges.demolab.com/badge/Expo_Modules-black?style=for-the-badge&logo=expo&logoColor=white)](https://docs.expo.dev/modules/overview/)
[![React-Native-Video](https://custom-icon-badges.demolab.com/badge/React_native_video-38d9c9?style=for-the-badge&logo=video&logoColor=white)](https://thewidlarzgroup.github.io/react-native-video/)
[![MMKV-Storage](https://custom-icon-badges.demolab.com/badge/MMKV_Storage-yellow?style=for-the-badge&logo=zap&logoColor=white)](https://github.com/mrousavy/react-native-mmkv)



</p>

## Build and Dev
0. Set-up React Native environment if you haven't already. [Guide](https://reactnative.dev/docs/set-up-your-environment)

1. clone
     ```bash
     git clone https://github.com/vega-org/vega-app.git
     ```
     ```
     cd vega-app
     ```
2. Install
     ```
     npm install
     ```
3. Prebuild
   ```
    npx expo prebuild -p android --clean
   ```
5. Open metro dev server
Dev
     ```
     npm run android
     ```
Build apk/aab
https://reactnative.dev/docs/signed-apk-android

## iOS / iPhone Support
- Targets **iOS 26+** and shares Vega's React Native screens and provider system with Android.
- Native **Dolby Vision & HDR playback** via `AVPlayer` with an `AetherEngine` 7.77.0 compatibility bridge for MKV and other containers.
- Build an unsigned IPA locally on macOS/Xcode (`npm run ios:unsigned`), download it alongside the TV APK and AAB from the `Action build` draft release built on pushes to `main`, or trigger the manual `iOS port build` workflow in [vega-org/vega-app](https://github.com/vega-org/vega-app), then sign before installing on a device.
- **Current limitations:** Direct magnet/peer-to-peer torrent playback and torrent downloads require an iOS torrent engine and are not currently supported on iOS.

---
> [!IMPORTANT]
> Vega App does not host, store, or provide any media content. It is not affiliated with or connected to any external providers or extensions. All content accessed through the app is managed and sourced directly by the user via third-party tools or integrations. Vega App has no control over it.

***

## Trakt Integration
Vega uses Trakt but is not endorsed or certified by Trakt


## License and attribution

Vega Mobile is source-available under the [Vega Noncommercial Share-Alike
License 1.0](LICENSE). You can use and modify it privately for noncommercial
purposes. Commercial use and monetization require separate written permission.

If you share a build or fork, publish the matching source under the same
license, identify your changes and keep the required credits. Include working
links to the original project and your version's source in the app.

> Based on Vega, developed by Vega Org and its contributors.
> [Original project](https://github.com/vega-org/vega-app)

See [NOTICE](NOTICE) for attribution and prior terms, [branding](TRADEMARK.md)
for naming forks and [contributing](CONTRIBUTING.md) for submissions.

## Leave a star if this was helpful

<a href="https://www.star-history.com/?repos=vega-org%2Fvega-app&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=vega-org/vega-app&type=date&theme=dark&legend=top-left&sealed_token=ajfKjwdP9VUHI3OOuOW40FrTlJWZRFXQqjUVf51d1HcT6QFCcR2mvv8ykA_FM5u7a9rqhzNtERwdQjth0A63L5tRJ6ImisXf5ktSU4eYU-SB1m3-xp5HOQ" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=vega-org/vega-app&type=date&legend=top-left&sealed_token=ajfKjwdP9VUHI3OOuOW40FrTlJWZRFXQqjUVf51d1HcT6QFCcR2mvv8ykA_FM5u7a9rqhzNtERwdQjth0A63L5tRJ6ImisXf5ktSU4eYU-SB1m3-xp5HOQ" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=vega-org/vega-app&type=date&legend=top-left&sealed_token=ajfKjwdP9VUHI3OOuOW40FrTlJWZRFXQqjUVf51d1HcT6QFCcR2mvv8ykA_FM5u7a9rqhzNtERwdQjth0A63L5tRJ6ImisXf5ktSU4eYU-SB1m3-xp5HOQ" />
 </picture>
</a>
