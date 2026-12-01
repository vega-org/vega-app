# Playback components and corresponding source

Vega uses AetherEngine by Vincent Herbst under LGPL-3.0 with the App Store/DRM
exception. The engine is unmodified. Exact integration version:
https://github.com/superuser404notfound/AetherEngine/tree/7.77.0

FFmpegBuild's shared libraries and source/build scripts (LGPL and notices included):
https://github.com/superuser404notfound/FFmpegBuild/tree/3.19.3

libdovi by quietvoid and contributors (MIT), packaged by LibDovi:
https://github.com/superuser404notfound/LibDovi/tree/2.2.0
https://github.com/quietvoid/dovi_tool

Anime4K by bloc97 (MIT), compiled into the engine; no upscaler enabled by Vega:
https://github.com/superuser404notfound/AetherEngine/blob/7.77.0/Sources/AetherEngine/Video/Metal/LineArtShaderSource.swift

The native build retains SwiftPM's resolved graph alongside its IPA. Dependencies
are subject to their own licenses. The FFmpeg frameworks must remain dynamically
embedded and replaceable. Vega's application source is at:
https://github.com/Hardik-K6/vega-app/tree/ios-port
