export type Chapter = {title: string; start: number};

export function chaptersFor(
  duration: number,
  ...sources: unknown[]
): Chapter[] {
  const chapters = new Map<number, Chapter>();
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      const start = Number(
        item?.startTime ?? item?.start_time ?? item?.from ?? item?.start,
      );
      if (
        !Number.isFinite(start) ||
        start < 0 ||
        (duration && start >= duration)
      )
        continue;
      const key = Math.round(start);
      if (!chapters.has(key))
        chapters.set(key, {
          start,
          title: String(
            item.title ||
              item.tags?.title ||
              item.name ||
              'Chapter ' + (chapters.size + 1),
          ),
        });
    }
  }
  return [...chapters.values()].sort((a, b) => a.start - b.start);
}

export function timestamp(t: number) {
  const safe = Math.max(0, Math.floor(t));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = String(safe % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

export function activeChapterFor(
  chapters: readonly Chapter[] | undefined,
  time: number,
): Chapter | undefined {
  if (!chapters?.length || !Number.isFinite(time) || time < 0) return undefined;
  let current: Chapter | undefined;
  for (const chapter of chapters) {
    if (chapter.start <= time + 0.5) current = chapter;
    else break;
  }
  return current;
}
