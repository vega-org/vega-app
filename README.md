![vega-high-resolution-logo-transparent](https://github.com/Zenda-Cross/vega-app/assets/143804558/b2eb446f-8e7f-4800-81e1-3320c82f33de)

# Vega-App
Android app for streaming and casting media.
### Features
- Play and Download.
- Cast support: Google Cast/DLNA with custom remuxer supports embedded audio and subtitle track change support.
- Tracking and Rating support on Trakt, MyAnimeList, Anilist, etc.
- External player and Downloader support.
- Sync with desktop app.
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

### Optional Vega accounts and cloud sync

Android, TV and iOS builds work without deploying the account backend. Leave the
account API URL unset to use the local library, history and playback progress.
Shared folder sync and third-party tracking work independently. A local build
keeps saved account profiles and credentials on the device without opening them.

To enable accounts, set `ACCOUNT_API_URL` to your HTTPS API base URL in `.env`
before building. Set `ACCOUNT_WEB_URL` for the sign-in site if your server does
not advertise it. The `EXPO_PUBLIC_ACCOUNT_API_URL` and `EXPO_PUBLIC_ACCOUNT_WEB_URL`
aliases take precedence. GitHub Actions reads `ACCOUNT_API_URL` and `ACCOUNT_WEB_URL`
from repository variables. These values are public. Changing them requires a
new native build.

### Sharing downloads with Syncthing

Enable **Settings → Data management → Folder sync** and share the download folder,
including `.vega-sync`, with Syncthing. Syncthing transfers the files. Vega uses
the folder to match completed downloads and subtitles and track removals.

While signed in, Vega shares only download records through the folder. Library,
history and progress follow the account settings. Pausing cloud sync or disabling
a category keeps those changes local. Signing out resumes the guest profile's
folder settings and leaves account data separate. Each account inherits the guest
folder toggle until you change it for that account.

## iOS / iPhone Support
- Targets **iOS 26+** and shares Vega's React Native screens and provider system with Android.
- Native **Dolby Vision & HDR playback** via `AVPlayer` with an `AetherEngine` 7.77.0 compatibility bridge for MKV and other containers.
- Build an unsigned IPA locally on macOS/Xcode (`npm run ios:unsigned`), download it alongside the TV APK and AAB from the `Action build` draft release built on pushes to `main`, or trigger the manual `iOS port build` workflow in [vega-org/vega-app](https://github.com/vega-org/vega-app), then sign before installing on a device.
- **Current limitations:** Direct magnet/peer-to-peer torrent playback and torrent downloads require an iOS torrent engine and are not currently supported on iOS.

---
> [!IMPORTANT]
> Providers must always be used to connect to a personal server or LAN you are authorised to use.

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
