import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockSetActivity = jest.fn(async () => true);
const mockClearActivity = jest.fn(async () => true);
let mockPresenceEnabled = true;
let mockDetailsEnabled = true;
let mockAdult = false;

jest.mock('react-native', () => ({
  Platform: {OS: 'android'},
  NativeModules: {
    VegaDiscordPresence: {
      setActivity: (data: Record<string, string | number | null>) =>
        mockSetActivity(data),
      clearActivity: () => mockClearActivity(),
    },
  },
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isDiscordPresenceEnabled: () => mockPresenceEnabled,
    isDiscordPresenceDetailsEnabled: () => mockDetailsEnabled,
  },
}));

jest.mock('../src/lib/providers/adultProvider', () => ({
  isAdultProvider: () => mockAdult,
}));

import {
  __resetDiscordPresenceForTests,
  buildExploringPayload,
  buildWatchingPayload,
  DISCORD_BUTTON_LABEL,
  DISCORD_BUTTON_URL,
  DISCORD_LARGE_IMAGE,
  leavePlayerPresence,
  parseWatchingEpisode,
  resolvePosterImage,
  setExploringPresence,
  setWatchingPresence,
} from '../src/lib/discord/discordPresence';

describe('discordPresence', () => {
  beforeEach(() => {
    mockPresenceEnabled = true;
    mockDetailsEnabled = true;
    mockAdult = false;
    mockSetActivity.mockReset().mockResolvedValue(true);
    mockClearActivity.mockReset().mockResolvedValue(true);
    __resetDiscordPresenceForTests();
  });

  it('builds the Exploring payload with the Vega icon, Get Vega button, and no timers', () => {
    expect(DISCORD_LARGE_IMAGE).toMatch(/^https:\/\/cdn\.discordapp\.com\//);
    expect(buildExploringPayload()).toEqual({
      details: 'Exploring',
      state: null,
      largeImage: DISCORD_LARGE_IMAGE,
      largeText: null,
      smallImage: null,
      smallText: null,
      buttonLabel: DISCORD_BUTTON_LABEL,
      buttonUrl: DISCORD_BUTTON_URL,
      startSeconds: null,
      endSeconds: null,
    });
  });

  it('parses Crunchyroll-style series episodes, clean names, and compact S#E# codes', () => {
    expect(
      parseWatchingEpisode('S3 E115 · Mastermind', 'Season 3', 'series'),
    ).toEqual({
      state: 'Mastermind',
      largeText: 'S3E115',
    });

    expect(
      parseWatchingEpisode('115. Mastermind', 'Season 3', 'series'),
    ).toEqual({
      state: 'Mastermind',
      largeText: 'S3E115',
    });

    expect(
      parseWatchingEpisode('Episode 115', 'Season 3', 'series'),
    ).toEqual({
      state: 'S3E115',
      largeText: null,
    });

    expect(parseWatchingEpisode('Director Cut', '', 'movie')).toEqual({
      state: 'Movie',
      largeText: null,
    });
  });

  it('builds the detailed Watching card with poster, small Vega badge, button, and timer', () => {
    const payload = buildWatchingPayload(
      {
        title: 'Black Clover',
        seasonTitle: 'Season 3',
        episodeTitle: 'S3 E115 · Mastermind',
        posterUrl: 'https://cdn.example/black-clover.jpg',
        mediaType: 'series',
        positionSeconds: 926,
        durationSeconds: 1429,
        playbackRate: 2,
      },
      true,
      2000,
    );

    expect(payload).toEqual({
      details: 'Black Clover',
      state: 'Mastermind',
      largeImage: 'https://cdn.example/black-clover.jpg',
      largeText: 'S3E115',
      smallImage: DISCORD_LARGE_IMAGE,
      smallText: 'Vega',
      buttonLabel: 'Get Vega',
      buttonUrl: 'https://vega-app.in',
      startSeconds: 1537,
      endSeconds: 2251,
    });
  });

  it('handles paused, live, private details-off, invalid/http/placeholder posters, and text bounds', () => {
    expect(resolvePosterImage('http://cdn.example/poster.jpg')).toBe(
      DISCORD_LARGE_IMAGE,
    );
    expect(
      resolvePosterImage('https://placehold.jp/24/363636/ffffff/500x750.png?text=Vega'),
    ).toBe(DISCORD_LARGE_IMAGE);

    expect(
      buildWatchingPayload(
        {
          title: 'Black Clover',
          seasonTitle: 'Season 3',
          episodeTitle: '115. Mastermind',
          posterUrl: 'file:///local/poster.jpg',
          paused: true,
          positionSeconds: 120,
          durationSeconds: 1400,
        },
        true,
        2000,
      ),
    ).toEqual({
      details: 'Black Clover',
      state: 'Paused · Mastermind',
      largeImage: DISCORD_LARGE_IMAGE,
      largeText: 'S3E115',
      smallImage: null,
      smallText: null,
      buttonLabel: 'Get Vega',
      buttonUrl: 'https://vega-app.in',
      startSeconds: null,
      endSeconds: null,
    });

    expect(
      buildWatchingPayload(
        {
          title: 'News',
          isLive: true,
          posterUrl: `https://cdn.example/${'a'.repeat(300)}.jpg`,
        },
        true,
        2000,
      ),
    ).toEqual({
      details: 'News',
      state: null,
      largeImage: DISCORD_LARGE_IMAGE,
      largeText: null,
      smallImage: null,
      smallText: null,
      buttonLabel: 'Get Vega',
      buttonUrl: 'https://vega-app.in',
      startSeconds: 2000,
      endSeconds: null,
    });

    const bounded = buildWatchingPayload(
      {title: 'X', episodeTitle: 'E'.repeat(140)},
      true,
      2000,
    );
    expect(bounded.details).toBe('X\u200b');
    expect(bounded.state?.length).toBe(128);
    expect(bounded.state?.endsWith('…')).toBe(true);

    expect(
      buildWatchingPayload(
        {
          title: 'Secret Show',
          episodeTitle: 'Episode 1',
          posterUrl: 'https://cdn.example/poster.jpg',
          positionSeconds: 10,
          durationSeconds: 100,
        },
        false,
        2000,
      ),
    ).toEqual({
      details: 'Watching',
      state: null,
      largeImage: DISCORD_LARGE_IMAGE,
      largeText: null,
      smallImage: null,
      smallText: null,
      buttonLabel: 'Get Vega',
      buttonUrl: 'https://vega-app.in',
      startSeconds: null,
      endSeconds: null,
    });
  });

  it('never sends NSFW titles and clears active status instead', async () => {
    await setExploringPresence();
    expect(mockSetActivity).toHaveBeenCalledTimes(1);

    mockAdult = true;
    await setWatchingPresence({
      providerValue: 'adult-provider',
      title: 'Private Title',
      positionSeconds: 10,
      durationSeconds: 100,
    });
    expect(mockSetActivity).toHaveBeenCalledTimes(1);
    expect(mockClearActivity).toHaveBeenCalledTimes(1);

    await leavePlayerPresence(true);
    expect(mockSetActivity).toHaveBeenCalledTimes(2);
    expect(mockSetActivity).toHaveBeenLastCalledWith(buildExploringPayload());
  });

  it('suppresses Exploring while player is open, deduplicates timer jitter, and retries after Activity miss', async () => {
    mockSetActivity.mockResolvedValueOnce(false);
    await setExploringPresence();
    expect(mockSetActivity).toHaveBeenCalledTimes(1);

    await setExploringPresence();
    expect(mockSetActivity).toHaveBeenCalledTimes(2);

    const baseNow = Math.floor(Date.now() / 1000);
    await setWatchingPresence({
      title: 'Black Clover',
      seasonTitle: 'Season 3',
      episodeTitle: 'Mastermind',
      positionSeconds: 100,
      durationSeconds: 1000,
    });
    expect(mockSetActivity).toHaveBeenCalledTimes(3);

    await setExploringPresence();
    expect(mockSetActivity).toHaveBeenCalledTimes(3);

    await setWatchingPresence({
      title: 'Black Clover',
      seasonTitle: 'Season 3',
      episodeTitle: 'Mastermind',
      positionSeconds: 101,
      durationSeconds: 1000,
    });
    expect(mockSetActivity).toHaveBeenCalledTimes(3);

    await setWatchingPresence({
      title: 'Black Clover',
      seasonTitle: 'Season 3',
      episodeTitle: 'Mastermind',
      positionSeconds: 500,
      durationSeconds: 1000,
    });
    expect(mockSetActivity).toHaveBeenCalledTimes(4);
    expect(mockSetActivity.mock.calls[3][0].endSeconds).toBeLessThanOrEqual(
      baseNow + 505,
    );

    await leavePlayerPresence(false);
    expect(mockClearActivity).toHaveBeenCalledTimes(1);
  });
});
