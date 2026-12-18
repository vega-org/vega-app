import {CinemaActions, RoundAction} from '../../../components/ui/Cinema';
import {CastButton} from 'react-native-google-cast';
import {Share, Pressable, StyleSheet} from 'react-native';
import {normalizeContentTags} from '../../../lib/contentTags';
import {fitArtworkSize} from '../../../lib/artworkLayout';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useMemo, useState} from 'react';
import {
  Image,
  Linking,
  View,
  findNodeHandle,
  useWindowDimensions,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import type {ResolvedAmbientBackdrop} from '../../../theme/ambientPalette';
import {AmbientHeroScrim} from '../../../theme/AmbientBackdrop';
import SkeletonLoader from '../../../components/Skeleton';
import AppText from '../../../components/ui/Text';
import SynopsisText from './SynopsisText';
import {isTV} from '../../../lib/tv';
import {TVFocusGuide, TVFocusable} from '../../../components/tv';
import useTVNavigationStore from '../../../lib/zustand/tvNavigationStore';

export const shouldShowSearchInOverview = ({
  hasFollow,
  hasWeb,
  hasExploreOrTrailer,
}: {
  hasFollow: boolean;
  hasWeb: boolean;
  hasExploreOrTrailer: boolean;
}): boolean => {
  // Save is always shown; move Search to the menu only when 3+ other actions fit on the page.
  const nonSearchActionCount =
    1 + (hasFollow ? 1 : 0) + (hasWeb ? 1 : 0) + (hasExploreOrTrailer ? 1 : 0);
  return nonSearchActionCount < 3;
};

interface ContentOverviewProps {
  artwork?: string;
  onViewSources?: () => void;
  sourceLabel?: string;
  ambientBackdrop?: ResolvedAmbientBackdrop | null;
  /** Sharp artwork fitted at its original ratio over the blurred backdrop. */
  headerPoster?: string;
  headerPosterAspectRatio?: number;
  genres?: string[];
  inLibrary: boolean;
  isFollowing?: boolean;
  isLoading: boolean;
  logo?: string;
  onBack: () => void;
  onFollowShow?: () => void;
  onOpenMenu?: () => void;
  backButtonRef?: React.RefObject<View | null>;
  onBackButtonLayout?: () => void;
  onOpenStory?: () => void;
  exploreRef?: React.RefObject<View | null>;
  onOpenWeb?: () => void;
  onSearchTitle?: () => void;
  onToggleLibrary: () => void;
  onToggleSynopsis: () => void;
  providerName: string;
  rating?: string;
  readMore: boolean;
  runtime?: string;
  synopsis: string;
  synopsisLoading: boolean;
  tags?: string[];
  title?: string;
  trailerUrl?: string;
  year?: string;
}

const HeaderIconButton = ({
  icon,
  label,
  onPress,
  focusRef,
  onLayout,
  preferredFocus = true,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
  focusRef?: React.RefObject<View | null>;
  onLayout?: () => void;
  preferredFocus?: boolean;
}) => {
  const colors = useM3Colors();

  return (
    <TVFocusable
      ref={focusRef}
      onLayout={onLayout}
      onFocus={() => {
        if (isTV && focusRef?.current) {
          const handle = findNodeHandle(focusRef.current);
          if (handle)
            useTVNavigationStore.getState().setActiveScreenFocusHandle(handle);
        }
      }}
      hasTVPreferredFocus={isTV && preferredFocus}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        alignItems: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
        borderColor: 'rgba(255, 255, 255, 0.16)',
        borderRadius: 22,
        borderWidth: 1,
        height: 44,
        justifyContent: 'center',
        width: 44,
      }}>
      <MaterialCommunityIcons name={icon} size={26} color="#FFFFFF" />
    </TVFocusable>
  );
};

const InfoAction = ({
  icon,
  label,
  onPress,
  focusRef,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
  focusRef?: React.RefObject<View | null>;
}) => {
  const colors = useM3Colors();

  return (
    <TVFocusable
      ref={focusRef}
      onFocus={() => {
        if (isTV && focusRef?.current) {
          const handle = findNodeHandle(focusRef.current);
          if (handle) {
            useTVNavigationStore.getState().setActiveScreenFocusHandle(handle);
          }
        }
      }}
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        alignItems: 'center',
        flex: 1,
        justifyContent: 'flex-start',
        minHeight: 76,
        paddingHorizontal: 4,
        paddingVertical: 8,
      }}>
      <MaterialCommunityIcons name={icon} size={30} color={colors.primary} />
      <AppText
        role="labelMediumEmphasized"
        numberOfLines={2}
        style={{
          color: colors.onSurfaceVariant,
          marginTop: 9,
          textAlign: 'center',
        }}>
        {label}
      </AppText>
    </TVFocusable>
  );
};

const CompactChip = ({label}: {label: string}) => {
  const colors = useM3Colors();

  return (
    <View
      style={{
        backgroundColor: colors.surfaceContainerHigh,
        borderColor: colors.outlineVariant,
        borderWidth: 1,
        borderRadius: 8,
        paddingHorizontal: 9,
        paddingVertical: 5,
      }}>
      <AppText role="labelMediumEmphasized" style={{color: colors.onSurface}}>
        {label}
      </AppText>
    </View>
  );
};

const ContentOverview = ({
  artwork,
  onViewSources,
  sourceLabel,
  ambientBackdrop,
  headerPoster,
  headerPosterAspectRatio,
  genres,
  inLibrary,
  isFollowing = false,
  isLoading,
  logo,
  onBack,
  onFollowShow,
  onOpenMenu,
  backButtonRef,
  onBackButtonLayout,
  onOpenStory,
  exploreRef,
  onOpenWeb,
  onSearchTitle,
  onToggleLibrary,
  onToggleSynopsis,
  providerName,
  rating,
  readMore,
  runtime,
  synopsis,
  synopsisLoading,
  tags,
  title,
  trailerUrl,
  year,
}: ContentOverviewProps) => {
  const insets = useSafeAreaInsets();
  const {width: screenWidth, height: viewportHeight} = useWindowDimensions();
  const artworkTop = (isTV ? 42 : insets.top + 12) + 8;
  const artworkSize = fitArtworkSize(
    headerPosterAspectRatio ?? 2 / 3,
    screenWidth - 48,
    340 - artworkTop - 20,
  );
  const colors = useM3Colors();
  const [logoFailed, setLogoFailed] = useState(false);
  const metadata = useMemo(
    () =>
      normalizeContentTags([
        year,
        runtime,
        ...(genres ?? []),
        ...(tags ?? []),
      ]).slice(0, 6),
    [genres, runtime, tags, year],
  );
  const normalizedRating = rating?.replace(/\s*\/\s*10$/i, '').trim();
  const trimmedTrailerUrl = trailerUrl?.trim();
  const showSearchInline =
    Boolean(onSearchTitle) &&
    shouldShowSearchInOverview({
      hasFollow: Boolean(onFollowShow),
      hasWeb: Boolean(onOpenWeb),
      hasExploreOrTrailer: Boolean(onOpenStory || trimmedTrailerUrl),
    });

  useEffect(() => {
    setLogoFailed(false);
  }, [logo]);

  if (!isTV) {
    const base = ambientBackdrop?.baseColor ?? colors.background;
    const visibleTags = metadata
      .filter(value => value !== year && value !== runtime)
      .slice(0, 3);
    const detail = [year, runtime, normalizedRating && '★ ' + normalizedRating]
      .filter(Boolean)
      .join('  ·  ');
    return (
      <View style={{backgroundColor: base}}>
        <View
          style={{
            minHeight: Math.min(630, Math.max(360, viewportHeight * 0.548)),
            justifyContent: 'flex-end',
          }}>
          {artwork && (
            <Image
              source={{uri: artwork}}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              resizeMethod="resize"
            />
          )}
          <LinearGradient
            colors={['#0007', 'transparent', '#0002', base]}
            locations={[0, 0.25, 0.56, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={{
              position: 'absolute',
              left: 20,
              right: 20,
              top: insets.top + 7,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}>
            <RoundAction icon="arrow-left" label="Back" onPress={onBack} />
            <View style={{flex: 1}} />
            <View style={{width: 36, height: 36, alignItems: 'center', justifyContent: 'center',
              borderRadius: 18, backgroundColor: 'rgba(66,66,70,0.65)'}}>
              <CastButton
                accessibilityLabel="Cast options"
                tintColor="white"
                style={{width: 24, height: 24}}
              />
            </View>
            {title && (
              <RoundAction
                icon="share-variant"
                label="Share title"
                onPress={() => {
                  void Share.share({message: title}).catch(() => {});
                }}
              />
            )}
            {onOpenMenu && (
              <RoundAction
                icon="dots-horizontal"
                label="More options"
                onPress={onOpenMenu}
              />
            )}
          </View>
          <View
            style={{
              alignItems: 'center',
              paddingHorizontal: 20,
              paddingTop: insets.top + 100,
            }}>
            {logo && !logoFailed ? (
              <Image
                source={{uri: logo}}
                onError={() => setLogoFailed(true)}
                resizeMode="contain"
                style={{width: '78%', height: 78}}
              />
            ) : (
              <AppText
                numberOfLines={3}
                adjustsFontSizeToFit
                style={{
                  color: colors.onBackground,
                  fontSize: 34,
                  lineHeight: 38,
                  fontWeight: '900',
                  letterSpacing: -1,
                  textAlign: 'center',
                }}>
                {title}
              </AppText>
            )}
            {!!visibleTags.length && (
              <AppText
                numberOfLines={1}
                style={{
                  color: colors.onBackground,
                  marginTop: 8,
                  fontSize: 15,
                }}>
                {visibleTags.join(' · ')}
              </AppText>
            )}
          </View>
        </View>
        <View style={{paddingHorizontal: 20}}>
          {onViewSources && (
            <CinemaActions
              label={sourceLabel || 'View Sources'}
              onPress={onViewSources}
              saved={inLibrary}
              onSave={onToggleLibrary}
            />
          )}
          <AppText
            style={{
              textAlign: 'center',
              marginTop: 11,
              color: colors.onSurfaceVariant,
              fontSize: 13,
            }}>
            {providerName}
          </AppText>
          {synopsisLoading ? (
            <SkeletonLoader show height={34} width="100%" />
          ) : (
            <SynopsisText
              synopsis={synopsis}
              expanded={readMore}
              onToggle={onToggleSynopsis}
            />
          )}
          {!!detail && (
            <AppText
              style={{
                color: colors.onSurfaceVariant,
                fontSize: 15,
                marginTop: 12,
              }}>
              {detail}
            </AppText>
          )}
          {trimmedTrailerUrl && onOpenStory && (
            <Pressable
              accessibilityRole="button"
              onPress={() => Linking.openURL(trimmedTrailerUrl)}
              style={{
                paddingVertical: 12,
                flexDirection: 'row',
                alignItems: 'center',
              }}>
              <AppText
                style={{
                  fontSize: 22,
                  lineHeight: 28,
                  fontWeight: '800',
                  color: colors.onBackground,
                }}>
                Trailer
              </AppText>
              <MaterialCommunityIcons
                name="chevron-right"
                size={24}
                color={colors.onSurfaceVariant}
              />
            </Pressable>
          )}
          <View style={{flexDirection: 'row', marginTop: 16}}>
            {onFollowShow && (
              <InfoAction
                icon={isFollowing ? 'bell-ring' : 'bell-plus-outline'}
                label={isFollowing ? 'Following' : 'Follow'}
                onPress={onFollowShow}
              />
            )}
            {showSearchInline && onSearchTitle && (
              <InfoAction
                icon="magnify"
                label="Search"
                onPress={onSearchTitle}
              />
            )}
            {onOpenWeb && (
              <InfoAction icon="web" label="Web" onPress={onOpenWeb} />
            )}
            {onOpenStory && (
              <InfoAction
                icon="book-open-page-variant-outline"
                label="Explore"
                onPress={onOpenStory}
              />
            )}
            {!onOpenStory && trimmedTrailerUrl && (
              <InfoAction
                icon="movie-play-outline"
                label="Trailer"
                onPress={() => Linking.openURL(trimmedTrailerUrl)}
              />
            )}
            {!onViewSources && (
              <InfoAction
                icon={inLibrary ? 'bookmark-check' : 'bookmark-plus-outline'}
                label={inLibrary ? 'Saved' : 'Save'}
                onPress={onToggleLibrary}
              />
            )}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View>
      <View
        style={{
          height: 340,
          overflow: 'hidden',
          width: '100%',
        }}>
        {ambientBackdrop ? (
          <AmbientHeroScrim
            backdrop={ambientBackdrop}
            heroHeight={340}
            viewportHeight={viewportHeight}
          />
        ) : (
          <LinearGradient
            colors={['rgba(0,0,0,0.12)', 'rgba(0,0,0,0.1)', colors.background]}
            locations={[0, 0.58, 1]}
            style={{
              height: 340,
              left: 0,
              position: 'absolute',
              right: 0,
              top: 0,
            }}
          />
        )}

        {headerPoster ? (
          <View
            pointerEvents="none"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              bottom: 20,
              left: 0,
              position: 'absolute',
              right: 0,
              top: artworkTop,
            }}>
            <View
              style={{
                width: artworkSize.width,
                height: artworkSize.height,
                borderRadius: 12,
                elevation: 12,
                overflow: 'hidden',
              }}>
              <Image
                source={{uri: headerPoster}}
                resizeMode="contain"
                resizeMethod="resize"
                style={{height: '100%', width: '100%'}}
              />
            </View>
          </View>
        ) : null}

        {onOpenMenu && (
          <View
            style={{
              position: 'absolute',
              right: 18,
              top: isTV ? 42 : insets.top + 12,
              zIndex: 2,
            }}>
            <HeaderIconButton
              icon="dots-vertical"
              label="More options"
              onPress={onOpenMenu}
              preferredFocus={false}
            />
          </View>
        )}
        <View
          style={{
            alignItems: 'center',
            flexDirection: 'row',
            left: 12,
            position: 'absolute',
            top: isTV ? 42 : insets.top + 12,
          }}>
          <HeaderIconButton
            focusRef={backButtonRef}
            onLayout={onBackButtonLayout}
            icon="arrow-left"
            label="Go back"
            onPress={onBack}
          />
        </View>
      </View>

      <View
        style={{
          backgroundColor: ambientBackdrop ? 'transparent' : colors.background,
          paddingHorizontal: 20,
        }}>
        <View
          style={{
            alignItems: 'flex-end',
            flexDirection: 'row',
            gap: 16,
            justifyContent: 'space-between',
          }}>
          <View style={{flex: 1, minWidth: 0}}>
            {isLoading ? (
              <SkeletonLoader show height={38} width={190} marginVertical={0} />
            ) : logo && !logoFailed ? (
              <Image
                source={{uri: logo}}
                onError={() => setLogoFailed(true)}
                resizeMode="contain"
                resizeMethod="resize"
                style={{height: 64, width: 220}}
              />
            ) : (
              <AppText
                role="headlineMediumEmphasized"
                numberOfLines={2}
                style={{color: colors.onBackground}}>
                {title || 'Unknown title'}
              </AppText>
            )}
          </View>
          {normalizedRating ? (
            <View
              style={{
                alignItems: 'baseline',
                flexDirection: 'row',
                paddingBottom: 4,
              }}>
              <AppText
                role="headlineMediumEmphasized"
                style={{color: colors.onBackground}}>
                {normalizedRating}
              </AppText>
              <AppText
                role="titleMediumEmphasized"
                style={{color: colors.onSurfaceVariant}}>
                /10
              </AppText>
            </View>
          ) : null}
        </View>

        {metadata.length > 0 ? (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 7,
              marginTop: 16,
            }}>
            {metadata.map(item => (
              <CompactChip key={item} label={item} />
            ))}
          </View>
        ) : null}

        <View
          style={{
            alignItems: 'center',
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginTop: 20,
          }}>
          <View style={{alignItems: 'center', flexDirection: 'row', flex: 1}}>
            <AppText
              role="titleLargeEmphasized"
              style={{color: colors.onBackground, marginRight: 12}}>
              Synopsis
            </AppText>
            <AppText
              role="labelLargeEmphasized"
              numberOfLines={1}
              style={{color: colors.primary}}>
              {providerName}
            </AppText>
          </View>
        </View>

        {synopsisLoading ? (
          <View style={{gap: 7, marginTop: 12}}>
            <SkeletonLoader show height={18} width="100%" marginVertical={0} />
            <SkeletonLoader show height={18} width="94%" marginVertical={0} />
            <SkeletonLoader show height={18} width="72%" marginVertical={0} />
          </View>
        ) : (
          <SynopsisText
            synopsis={synopsis}
            expanded={readMore}
            onToggle={onToggleSynopsis}
          />
        )}

        <TVFocusGuide
          trapFocusRight={true}
          style={{
            flexDirection: 'row',
            marginHorizontal: -4,
            marginTop: 18,
          }}>
          {onFollowShow ? (
            <InfoAction
              icon={isFollowing ? 'bell-ring' : 'bell-plus-outline'}
              label={isFollowing ? 'Following' : 'Follow'}
              onPress={onFollowShow}
            />
          ) : null}
          {showSearchInline && onSearchTitle ? (
            <InfoAction icon="magnify" label="Search" onPress={onSearchTitle} />
          ) : null}
          {onOpenWeb ? (
            <InfoAction icon="web" label="Web" onPress={onOpenWeb} />
          ) : null}
          {onOpenStory ? (
            <InfoAction
              icon="book-open-page-variant-outline"
              label="Explore"
              focusRef={exploreRef}
              onPress={onOpenStory}
            />
          ) : trimmedTrailerUrl ? (
            <InfoAction
              icon="movie-play-outline"
              label="Trailer"
              onPress={() => Linking.openURL(trimmedTrailerUrl)}
            />
          ) : null}
          <InfoAction
            icon={inLibrary ? 'bookmark-check' : 'bookmark-plus-outline'}
            label={inLibrary ? 'Saved' : 'Save'}
            onPress={onToggleLibrary}
          />
        </TVFocusGuide>
      </View>
    </View>
  );
};

export default ContentOverview;
