"""Check the bridge and dynamically embedded demux libraries; not a playback test."""
import pathlib, plistlib, sys
app = pathlib.Path(sys.argv[1])
info = plistlib.loads((app / 'Info.plist').read_bytes())
exe = (app / info['CFBundleExecutable']).read_bytes()
for marker in (b'VegaNativeVideoManager', b'AetherEngine'):
    if marker not in exe:
        raise SystemExit(f'Missing native playback component: {marker!r}')
for name in ('AetherLibavformat', 'AetherLibavcodec', 'AetherLibavutil'):
    binary = app / 'Frameworks' / (name + '.framework') / name
    if not binary.is_file() or binary.stat().st_size < 4096:
        raise SystemExit('Missing dynamic playback framework: ' + name)
if not (app / 'licenses' / 'AetherEngine-LGPL-3.0.txt').is_file():
    raise SystemExit('Playback license resources missing')
print('PASS: native bridge, AetherEngine and dynamic FFmpeg frameworks are packaged; device playback remains unverified.')
