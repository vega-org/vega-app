func check(_ value: @autoclosure () -> Bool, _ message: String) {
  if !value() { fatalError(message) }
}
let original: NSDictionary = ["uri": "https://example.test/movie.mkv", "headers": ["Referer": "origin"], "startPosition": 4000]
let metadata: NSDictionary = ["uri": "https://example.test/movie.mkv", "headers": ["Referer": "origin"], "startPosition": 4000, "metadata": ["title": "new"]]
check(VegaPlaybackPolicy.sameMedia(original, metadata), "metadata must not restart playback")
check(!VegaPlaybackPolicy.sameMedia(original, ["uri": "other"]), "URL change must restart")
check(!VegaPlaybackPolicy.sameMedia(original, ["uri": "https://example.test/movie.mkv", "headers": ["Referer": "changed"], "startPosition": 4000]), "header change must restart")
check(!VegaPlaybackPolicy.sameMedia(original, nil), "first load")
let subtitles: NSDictionary = ["textTracks": [["uri": "file:///new.vtt"]]]
check(!VegaPlaybackPolicy.sameSubtitles(subtitles, original), "subtitle changes must be applied")
check(VegaPlaybackPolicy.sameSubtitles(original, metadata), "missing subtitles equal empty")
check(VegaPlaybackPolicy.trackOrdinal("1", count: 3) == 1, "string subtitle indices")
check(VegaPlaybackPolicy.trackOrdinal(NSNumber(value: 0), count: 3) == 0, "numeric audio indices")
let invalidIndices: [Any] = ["-1", "3", "n/a", "1.5", NSNumber(value: -1), NSNumber(value: 1.5), NSNumber(value: Double.infinity)]
for invalid in invalidIndices {
  check(VegaPlaybackPolicy.trackOrdinal(invalid, count: 3) == nil, "invalid track index")
}
check(VegaPlaybackPolicy.trackOrdinal(0, count: 0) == nil, "empty tracks")
print("PASS: native source identity, subtitle changes and track index policies")
