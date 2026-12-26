// Only title-page identifiers travel with the resume pointer. Never export playback URLs.
export function safeDetailLink(value: string): boolean {
  if (!value || value.length > 4096 || /[\x00-\x1f\\]|^(?:file|content|local|vega-local|vega-sync|data|javascript|blob|magnet):|^\/\/|^\/(?:storage|sdcard|Users|home|data|mnt)\/|\.(?:mp4|mkv|m3u8|mpd|webm)(?:[?#]|$)/i.test(value)) return false;
  if (/(?:^|[?&"'])[^?&"']*(?:token|sig(?:nature)?|expires|auth|password|cookie|headers?|api[_-]?key|secret|stream)["']?\s*[:=]|https?:\/\/[^/?#]*@/i.test(value)) return false;
  return !/^[a-z]+:/i.test(value) || /^https?:\/\//i.test(value);
}

export function resumeCard(title: string, provider: string | undefined, link: string | undefined,
  poster?: string, seasonNumber?: number, episodeNumber?: number, seasonTitle?: string, episodeName?: string) {
  if (!title || !provider || provider === 'local' || provider.length > 160 || !link || !safeDetailLink(link)) return undefined;
  const number = (n?: number) => n != null && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  return {
    title: title.slice(0, 300), provider, link,
    poster: poster && /^https?:\/\//i.test(poster) && poster.length <= 2048 && safeDetailLink(poster) ? poster : undefined,
    seasonNumber: number(seasonNumber), episodeNumber: number(episodeNumber),
    seasonTitle: seasonTitle?.slice(0, 300), episodeName: episodeName?.slice(0, 300),
  };
}
export type ResumeCard = NonNullable<ReturnType<typeof resumeCard>>;
