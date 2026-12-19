import React, {useState} from 'react';
import {
  View,
  Image,
  Modal,
  Pressable,
  Share,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import {SafeAreaInsetsContext} from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Text from '../ui/Text';
import type {EpisodeLink, Link} from '../../lib/providers/types';

const blue = '#0A84FF';
const panel = '#1C1C1E';
export function SeasonMenu({
  items,
  current,
  onSelect,
}: {
  items: Link[];
  current: Link;
  onSelect: (item: Link) => void;
}) {
  const [rect, setRect] = useState<{x: number; y: number}>();
  const anchor = React.useRef<View>(null);
  const {height, width} = useWindowDimensions();
  const h = Math.min(height * 0.46, 16 + items.length * 46);
  return (
    <>
      <Pressable
        ref={anchor}
        accessibilityRole="button"
        accessibilityLabel="Select season"
        accessibilityState={{expanded: !!rect}}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          borderRadius: 11,
          paddingHorizontal: 10,
          height: 33,
          gap: 5,
          backgroundColor: panel,
          maxWidth: '68%',
        }}
        onPress={() =>
          anchor.current?.measureInWindow((x, y, _, hh) =>
            setRect({
              x,
              y: y + hh + h < height - 32 ? y + hh : Math.max(36, y - h),
            }),
          )
        }>
        <Text
          numberOfLines={1}
          style={{color: blue, fontWeight: '600', fontSize: 17, flexShrink: 1}}>
          {current.title || 'Season 1'}
        </Text>
        <Ionicons name="chevron-down" color={blue} size={17} />
      </Pressable>
      <Modal
        visible={!!rect}
        transparent
        animationType="fade"
        onRequestClose={() => setRect(undefined)}>
        <Pressable
          accessibilityLabel="Dismiss seasons"
          style={StyleSheet.absoluteFill}
          onPress={() => setRect(undefined)}
        />
        <ScrollView
          style={{
            position: 'absolute',
            left: rect?.x,
            top: rect?.y,
            maxHeight: h,
            width: Math.min(
              width - 40,
              Math.max(134, ...items.map(it => it.title.length * 9 + 38)),
            ),
            borderRadius: 17,
            backgroundColor: '#222226',
            elevation: 8,
          }}
          contentContainerStyle={{paddingVertical: 8}}>
          {items.map((it, i) => (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityState={{selected: it === current}}
              onPress={() => {
                setRect(undefined);
                onSelect(it);
              }}
              style={{
                paddingHorizontal: 13,
                minHeight: 46,
                justifyContent: 'center',
              }}>
              <Text numberOfLines={1} style={{fontSize: 16, color: 'white'}}>
                {it.title || 'Season ' + (i + 1)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </Modal>
    </>
  );
}

export function EpisodeTile({
  item,
  idx,
  uri,
  show,
  watched,
  onLongPress,
  onPress,
  onMenu,
  onDetails,
  control,
  selected,
}: {
  item: EpisodeLink;
  idx: number;
  uri?: string;
  show: string;
  watched: boolean;
  onLongPress: () => void;
  onPress: () => void;
  onMenu: () => void;
  onDetails?: () => void;
  control: React.ReactNode;
  selected?: boolean;
}) {
  const w = Math.min(useWindowDimensions().width * 0.61, 370);
  const title =
    item.title.replace(/^(?:episode|ep\.?)\s*\d+\s*(?:-|:|\.|–)\s*/i, '') ||
    item.title;
  return (
    <View
      style={{
        opacity: watched ? 0.6 : 1,
        width: w,
        height: Math.max(208, w * 0.944),
        borderRadius: 14,
        marginRight: 12,
        overflow: 'hidden',
        backgroundColor: '#27272B',
      }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          selected === undefined
            ? item.title
            : (selected ? 'Deselect ' : 'Select ') + item.title
        }
        accessibilityState={selected === undefined ? undefined : {selected}}
        onPress={onPress}
        onLongPress={onLongPress}
        style={StyleSheet.absoluteFill}>
        {!!uri && (
          <Image
            source={{uri}}
            style={{width: '100%', height: '100%'}}
            resizeMode="cover"
          />
        )}
        {!!uri && (
          <Image
            source={{uri}}
            blurRadius={22}
            style={{...StyleSheet.absoluteFill, top: '46%', height: '54%'}}
            resizeMode="cover"
          />
        )}
        <LinearGradient
          colors={['transparent', '#12121744', '#17171BC9', '#18181AE6']}
          locations={[0, 0.32, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={{position: 'absolute', bottom: 39, left: 12, right: 12}}>
          <Text
            numberOfLines={1}
            style={{fontSize: 11, fontWeight: '700', color: '#D1D1D6'}}>
            EPISODE {idx + 1}
          </Text>
          <Text
            numberOfLines={1}
            style={{fontSize: 16, lineHeight: 21, color: 'white'}}>
            {title}
          </Text>
          <Text
            numberOfLines={3}
            style={{fontSize: 13, lineHeight: 18, color: '#C7C7CC'}}>
            {item.description?.trim() || show}
          </Text>
        </View>
      </Pressable>
      <View
        pointerEvents="none"
        style={{
          ...StyleSheet.absoluteFill,
          borderWidth: 0.6,
          borderColor: '#ffffff42',
          borderRadius: 14,
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: 0,
          left: 12,
          right: 2,
          height: 41,
          flexDirection: 'row',
          alignItems: 'center',
        }}>
        <Pressable
          onPress={onDetails || onPress}
          accessibilityLabel={
            onDetails
              ? 'Episode details for ' + item.title
              : 'Play ' + item.title
          }
          style={{
            flexDirection: 'row',
            gap: 5,
            alignItems: 'center',
            flex: 1,
            height: 40,
          }}>
          <Ionicons
            name={watched ? 'checkmark-circle' : 'play'}
            color="#D1D1D6"
            size={14}
          />
          <Text numberOfLines={1} style={{color: '#D1D1D6', fontSize: 13}}>
            {watched ? 'Watched' : onDetails ? 'Details' : 'Play'}
          </Text>
        </Pressable>
        {control}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Actions for ' + item.title}
          onPress={onMenu}
          style={{
            width: 36,
            height: 40,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Ionicons name="ellipsis-vertical" color="white" size={17} />
        </Pressable>
      </View>
    </View>
  );
}

export function EpisodeSheet({
  item,
  uri,
  show,
  idx,
  watched,
  dismiss,
  play,
  download,
  mark,
  more,
}: {
  item: EpisodeLink;
  uri?: string;
  show: string;
  idx: number;
  watched: boolean;
  dismiss: () => void;
  play: () => void;
  download: () => void;
  mark: () => void;
  more: () => void;
}) {
  const bottom = React.useContext(SafeAreaInsetsContext)?.bottom || 0;
  const actions: [
    string,
    React.ComponentProps<typeof Ionicons>['name'],
    () => void,
  ][] = [
    ['Download', 'arrow-down-circle-outline', download],
    ['Go to Episode', 'information-circle-outline', play],
    [
      watched ? 'Mark as Unwatched' : 'Mark as Watched',
      'checkmark-circle-outline',
      mark,
    ],
    [
      'Share Episode',
      'share-outline',
      () => {
        void Share.share({message: show + ' · ' + item.title}).catch(() => {});
      },
    ],
    [
      'Share Show',
      'share-outline',
      () => {
        void Share.share({message: show}).catch(() => {});
      },
    ],
    ['More actions', 'ellipsis-horizontal-circle-outline', more],
  ];
  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={dismiss}
      statusBarTranslucent>
      <View
        style={{flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end'}}>
        <Pressable
          style={{flex: 1}}
          onPress={dismiss}
          accessibilityLabel="Close"
        />
        <ScrollView
          style={{
            backgroundColor: panel,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            flexGrow: 0,
            maxHeight: '85%',
          }}
          contentContainerStyle={{paddingBottom: bottom + 12}}>
          <View
            style={{
              alignSelf: 'center',
              width: 32,
              height: 4,
              marginTop: 5,
              backgroundColor: '#ffffff38',
              borderRadius: 2,
            }}
          />
          <View
            style={{
              padding: 20,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}>
            {uri && (
              <Image
                source={{uri}}
                style={{width: '34%', aspectRatio: 16 / 9, borderRadius: 13}}
              />
            )}
            <View style={{flex: 1}}>
              <Text style={{color: '#A1A1A6', fontSize: 13}}>
                EPISODE {idx + 1}
              </Text>
              <Text style={{color: 'white', fontSize: 16}} numberOfLines={2}>
                {item.title}
              </Text>
            </View>
          </View>
          {actions.map(([label, icon, fn], i) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              style={{
                minHeight: 48,
                paddingHorizontal: 22,
                gap: 15,
                flexDirection: 'row',
                alignItems: 'center',
                borderTopWidth: [0, 2, 3, 5].includes(i) ? 0.5 : 0,
                borderColor: '#ffffff20',
              }}
              onPress={() => {
                dismiss();
                fn();
              }}>
              <Ionicons name={icon} color={blue} size={21} />
              <Text style={{color: 'white', fontSize: 17}}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}
