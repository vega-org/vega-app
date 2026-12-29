/** Latest-position scheduling for the seek preview. Playback never waits on this work. */
export type PreviewNativeModule = {
  getThumbnail: (
    source: string,
    timestampMs: number,
    headers: Record<string, string>,
    options: Record<string, string | number | boolean>,
  ) => Promise<{uri: string}>;
  cancelPreview?: (session: string) => void;
  releaseThumbnail?: (uri: string) => void;
};

let nextSession = 0;
const MAX_MEMORY_FRAMES = 96;

export class SeekThumbnailSession {
  private readonly cache = new Map<number, string>();
  private owner = this.newOwner();
  private pending: number | null = null;
  private wanted: number | null = null;
  private busy = false;
  private active = false;
  private disposed = false;
  private retryAt = 0;
  private nextRequestAt = 0;
  private frameRevision = 0;
  private visibleUri: string | null = null;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly native: PreviewNativeModule,
    private readonly source: string,
    private readonly headers: Record<string, string>,
    private readonly publish: (uri: string | null, loading: boolean) => void,
    private readonly intervalMs = 0,
  ) {}

  request(timestampMs: number) {
    if (this.disposed) return;
    if (this.wanted === null) this.nextRequestAt = Date.now() + this.intervalMs;
    this.active = true;
    this.wanted = timestampMs;
    const cached = this.cache.get(timestampMs);
    if (cached) {
      this.pending = null;
      this.cache.delete(timestampMs);
      this.cache.set(timestampMs, cached);
      this.showFrame(cached, false);
      return;
    }

    if (Date.now() < this.retryAt) {
      this.pending = null;
      this.publish(null, false);
      return;
    }
    this.pending = timestampMs;
    this.publish(null, true);
    // Movement replaces the pending position while the throttle or decoder is busy.
    this.drain();
  }

  pause() {
    if (!this.active) return;
    this.active = false;
    this.pending = null;
    this.wanted = null;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.native.cancelPreview?.(this.owner);
    this.owner = this.newOwner();
    if (this.visibleUri) this.native.releaseThumbnail?.(this.visibleUri);
    this.visibleUri = null;
  }

  dispose() {
    this.pause();
    this.disposed = true;
    this.cache.clear();
  }

  private newOwner() {
    return `seek-preview-${++nextSession}`;
  }

  private showFrame(uri: string, loading: boolean) {
    const previous = this.visibleUri;
    this.visibleUri = uri;
    this.frameRevision++;
    this.publish(uri, loading);
    if (previous && previous !== uri) this.native.releaseThumbnail?.(previous);
  }

  private drain() {
    if (this.disposed || !this.active || this.busy || this.timer || this.pending === null) return;
    if (Date.now() < this.retryAt) {
      this.pending = null;
      this.publish(null, false);
      return;
    }
    const delay = this.nextRequestAt - Date.now();
    if (delay > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.drain();
      }, delay);
      return;
    }
    this.nextRequestAt = Date.now() + this.intervalMs;
    const timestamp = this.pending;
    const owner = this.owner;
    const frameRevision = this.frameRevision;
    this.pending = null;
    this.busy = true;
    void this.native.getThumbnail(this.source, timestamp, this.headers, {
      previewSession: owner,
      maxWidth: 320,
      maxHeight: 180,
      quality: 72,
      cache: true,
    }).then(result => {
      if (!this.active || this.disposed || owner !== this.owner) {
        this.native.releaseThumbnail?.(result.uri);
        return;
      }
      if (!this.native.releaseThumbnail) {
        this.cache.set(timestamp, result.uri);
        if (this.cache.size > MAX_MEMORY_FRAMES) {
          this.cache.delete(this.cache.keys().next().value!);
        }
      }
      if (this.wanted === timestamp) {
        this.pending = null;
        this.showFrame(result.uri, false);
      } else if (this.intervalMs > 0 && this.pending !== null && this.frameRevision === frameRevision) {
        // Update the picture while the swipe is still moving.
        this.showFrame(result.uri, true);
      } else {
        this.native.releaseThumbnail?.(result.uri);
      }
    }).catch(() => {
      if (!this.active || this.disposed || owner !== this.owner) return;
      // Repeated failures (unsupported codecs, expired links) must not saturate
      // the network and decoder while the user is still scrubbing.
      this.retryAt = Date.now() + 2_000;
      this.pending = null;
      this.publish(null, false);
    }).finally(() => {
      this.busy = false;
      if (this.disposed || !this.active || this.pending === null) return;
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.drain();
      }, 40);
    });
  }
}
