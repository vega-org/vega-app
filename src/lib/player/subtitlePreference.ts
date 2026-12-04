import {languageLabel} from './languageLabel';

export function subtitlePreferenceKey(provider: string, infoUrl: string, isMovie: boolean) {
  return 'subtitlePreference:' + JSON.stringify([provider, isMovie ? 'movie' : 'series', infoUrl]);
}

export function subtitleLanguagePreference(language?: string) {
  const label = languageLabel(language);
  return label ? 'language:' + label : 'auto';
}

export function preferredSubtitleIndex(
  preference: string,
  tracks: ReadonlyArray<{language?: string; index: number}>,
) {
  if (!preference.startsWith('language:')) return undefined;
  const label = preference.slice('language:'.length).toLowerCase();
  return tracks.find(track => languageLabel(track.language).toLowerCase() === label)?.index;
}
