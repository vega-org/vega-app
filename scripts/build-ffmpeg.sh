#!/usr/bin/env bash
set -euo pipefail

# Match the Maven dependency in with-custom-native-modules.js. Build the same
# LGPL HTTPS tier; do not combine FFmpeg 6 JNI libraries with the FFmpeg 8 API.
# The Maven libraries are built with --enable-small (-Os). --speed builds
# FFmpeg at -O3 for software video decoding, so both ARM ABIs come from here
# and replace the Maven native libraries. The Maven Java API stays in use.
readonly revision=469e560b89a9ba4cab357d2c306c676b0c611745
readonly ndk_version=27.2.12479018
readonly abis=(armeabi-v7a arm64-v8a)
project_root="$(cd "$(dirname "$0")/.." && pwd)"
output="$project_root/.native/ffmpeg"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?Android SDK is required}}"
export ANDROID_NDK_ROOT="${ANDROID_NDK_ROOT:-$ANDROID_SDK_ROOT/ndk/$ndk_version}"
test -f "$ANDROID_NDK_ROOT/source.properties"
grep -Eq "Pkg.Revision *= *$ndk_version$" "$ANDROID_NDK_ROOT/source.properties"

work="$(mktemp -d "${TMPDIR:-/tmp}/vega-ffmpeg.XXXXXXXX")"
on_exit() {
  local result=$?
  if (( result != 0 )) && [[ -f "$work/source/android-8.1-lts/build.log" ]]; then
    tail -200 "$work/source/android-8.1-lts/build.log"
  fi
  echo "FFmpeg source/build logs retained in: $work"
}
trap on_exit EXIT
git clone --filter=blob:none --no-checkout https://github.com/ffmpegkit-maintained/ffmpeg.git "$work/source"
git -C "$work/source" sparse-checkout set android-8.1-lts
git -C "$work/source" checkout --detach "$revision"
cd "$work/source/android-8.1-lts"
./android.sh --speed --enable-gnutls --enable-gmp \
  --enable-android-media-codec --enable-android-zlib \
  --disable-arm-v7a-neon --disable-x86 --disable-x86-64 \
  --api-level=28 --no-archive

rm -rf "$output"
mkdir -p "$output/licenses"
for abi in "${abis[@]}"; do
  mkdir -p "$output/$abi"
  for library in "android/libs/$abi"/*.so; do
    # React Native already provides this runtime for each ABI.
    [[ "$(basename "$library")" == libc++_shared.so ]] && continue
    cp "$library" "$output/$abi/"
  done
done
cp android/ffmpeg-kit-android-lib/src/main/res/raw/*.txt "$output/licenses/"
printf 'FFmpegKit HTTPS 8.1.9 (built with --speed)\nSource: https://github.com/ffmpegkit-maintained/ffmpeg/tree/%s\n' "$revision" > "$output/licenses/SOURCE.txt"
python3 "$project_root/scripts/check-ffmpeg-abis.py" "$output" --abis "${abis[@]}"
if grep -aq -- '--enable-small' "$output/arm64-v8a/libavcodec.so"; then
  echo "libavcodec was built with --enable-small" >&2
  exit 1
fi
