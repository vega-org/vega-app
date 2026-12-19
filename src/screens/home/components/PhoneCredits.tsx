import React from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  StyleSheet,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {
  useTmdbStory,
  type StoryVideo,
  type TmdbStoryCastMember,
} from '../../../lib/hooks/useTmdbStory';
import type {Info} from '../../../lib/providers/types';
import Text from '../../../components/ui/Text';

function Heading({children}: {children: string}) {
  return (
    <Text
      style={{
        fontSize: 22,
        letterSpacing: -0.65,
        fontWeight: '800',
        color: 'white',
        marginTop: 34,
        marginBottom: 14,
      }}>
      {children}
    </Text>
  );
}
function Fact({label, value}: {label: string; value?: string}) {
  return value ? (
    <View style={{marginBottom: 15, paddingRight: 20}}>
      <Text style={{color: '#fff', fontSize: 14, lineHeight: 18}}>{label}</Text>
      <Text style={{color: '#98989F', fontSize: 14, lineHeight: 18}}>
        {value}
      </Text>
    </View>
  ) : null;
}
const art = (s?: string) =>
  s?.startsWith('/') ? 'https://image.tmdb.org/t/p/w500' + s : s;
export default function PhoneCredits({
  info,
  year,
  runtime,
  search,
}: {
  info: Info;
  year?: string;
  runtime?: string;
  search: (title: string) => void;
}) {
  const {data} = useTmdbStory({
    enabled: !!(info.tmdbId || info.imdbId),
    imdbId: info.imdbId,
    tmdbId: info.tmdbId,
    type: info.type,
  });
  const {width} = useWindowDimensions();
  const small = Math.min(150, width * 0.254),
    wide = Math.min(360, width * 0.61);
  const people: TmdbStoryCastMember[] = data?.cast?.length
    ? data.cast
    : (info.cast || [])
        .filter(n => typeof n === 'string')
        .map((name, id) => ({id, name}));
  const videos: StoryVideo[] = data?.trailers?.length
    ? data.trailers
    : [
        {
          id: 'trailer',
          name: data?.trailerName,
          url: info.trailerUrl || data?.trailerUrl,
          youtubeKey: data?.trailerKey,
          thumbnail: data?.trailerThumbnail,
        },
      ];
  const extra = (v: StoryVideo) =>
    /interview|behind the scenes|featurette|bonus|making of/i.test(
      v.name || '',
    );
  const rail = (bonus: boolean) => {
    const clips = videos.filter(
      v =>
        extra(v) === bonus &&
        (v.youtubeKey || /^https?:\/\//i.test(v.url || '')),
    );
    if (!clips.length) return null;
    return (
      <>
        <Heading>{bonus ? 'Bonus Content' : 'Trailers'}</Heading>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {clips.map((v, i) => {
            const url = v.youtubeKey
              ? 'https://www.youtube.com/watch?v=' +
                encodeURIComponent(v.youtubeKey)
              : v.url!;
            const uri =
              v.thumbnail ||
              (v.youtubeKey
                ? 'https://i.ytimg.com/vi/' + v.youtubeKey + '/hqdefault.jpg'
                : info.image);
            return (
              <Pressable
                key={i}
                onPress={() => {
                  void Linking.openURL(url).catch(() => {});
                }}
                accessibilityRole="button"
                style={{
                  width: wide,
                  height: wide * 0.716,
                  borderRadius: 14,
                  overflow: 'hidden',
                  backgroundColor: '#1C1C1E',
                  marginRight: 12,
                }}>
                {!!uri && (
                  <Image style={StyleSheet.absoluteFill} source={{uri}} />
                )}
                <LinearGradient
                  colors={['transparent', '#16161aee']}
                  style={{
                    ...StyleSheet.absoluteFill,
                    top: '35%',
                    justifyContent: 'flex-end',
                    padding: 13,
                  }}>
                  <Text
                    numberOfLines={2}
                    style={{fontSize: 16, color: 'white'}}>
                    {v.name || info.title}
                  </Text>
                  <Text style={{fontSize: 13, color: '#D1D1D6', marginTop: 6}}>
                    ▶ Play
                  </Text>
                </LinearGradient>
              </Pressable>
            );
          })}
        </ScrollView>
      </>
    );
  };
  const m = info as Info & {
    year?: string;
    language?: string;
    country?: string;
    subtitles?: string;
    audio?: string;
    advisories?: string;
    accessibility?: string;
  };
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const lang =
    data?.originalLanguage ||
    str(m.language) ||
    info.tags
      ?.filter(t =>
        /^(english|hindi|tamil|telugu|korean|spanish|japanese|malayalam|bengali|kannada|marathi)$/i.test(
          t,
        ),
      )
      .join(', ');
  return (
    <View
      style={{paddingLeft: 20, paddingBottom: 28, backgroundColor: 'black'}}>
      {rail(false)}
      {rail(true)}
      {!!data?.relatedTitles?.length && (
        <>
          <Heading>Related</Heading>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {data.relatedTitles.map((r, i) => (
              <Pressable
                key={i}
                accessibilityLabel={r.title}
                onPress={() => search(r.title)}
                style={{
                  width: small,
                  height: small * 1.5,
                  marginRight: 12,
                  borderRadius: 14,
                  backgroundColor: '#1C1C1E',
                  overflow: 'hidden',
                  justifyContent: 'center',
                }}>
                {r.image ? (
                  <Image
                    style={StyleSheet.absoluteFill}
                    source={{uri: art(r.image)}}
                  />
                ) : (
                  <Text style={{color: 'white', textAlign: 'center'}}>
                    {r.title}
                  </Text>
                )}
              </Pressable>
            ))}
          </ScrollView>
        </>
      )}
      {!!people.length && (
        <>
          <Heading>Cast &amp; Crew</Heading>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {people.map((p, i) => (
              <View
                key={i}
                style={{width: small, marginRight: 12, alignItems: 'center'}}>
                <View
                  style={{
                    width: small,
                    height: small,
                    borderRadius: small / 2,
                    backgroundColor: '#303035',
                    overflow: 'hidden',
                    justifyContent: 'center',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}>
                  {p.profilePath ? (
                    <Image
                      style={StyleSheet.absoluteFill}
                      source={{uri: art(p.profilePath)}}
                    />
                  ) : (
                    <Text style={{color: '#ddd', fontSize: 25}}>
                      {p.name?.[0]}
                    </Text>
                  )}
                </View>
                <Text
                  numberOfLines={2}
                  style={{fontSize: 13, textAlign: 'center', color: 'white'}}>
                  {p.name}
                </Text>
                <Text
                  numberOfLines={2}
                  style={{fontSize: 12, textAlign: 'center', color: '#98989F'}}>
                  {p.character}
                </Text>
              </View>
            ))}
          </ScrollView>
        </>
      )}
      <Heading>Information</Heading>
      <Fact
        label="Released"
        value={
          year ||
          data?.releaseDate?.slice(0, 4) ||
          str(m.year) ||
          info.tags?.find(t => /^\d{4}$/.test(t))
        }
      />
      <Fact label="Rated" value={data?.certification} />
      <Fact label="Content Advisories" value={str(m.advisories)} />
      <Fact
        label="Region of Origin"
        value={data?.countries?.join(', ') || str(m.country)}
      />
      <Fact
        label="Runtime"
        value={runtime || (data?.runtime ? data.runtime + ' min' : undefined)}
      />
      <Fact label="Genre" value={data?.genres?.join(', ')} />
      <Fact label="Type" value={info.type === 'movie' ? 'Movie' : 'TV Show'} />
      {!!(lang || str(m.audio) || str(m.subtitles)) && (
        <>
          <Heading>Languages</Heading>
          <Fact label="Original Audio" value={lang} />
          <Fact label="Audio" value={str(m.audio)} />
          <Fact label="Subtitles" value={str(m.subtitles)} />
        </>
      )}
      {!!str(m.accessibility) && (
        <>
          <Heading>Accessibility</Heading>
          <Text style={{color: '#98989F', paddingRight: 20}}>
            {str(m.accessibility)}
          </Text>
        </>
      )}
    </View>
  );
}
