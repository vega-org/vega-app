import React from 'react';
import * as RN from 'react-native';
import {View, ViewStyle, StyleProp, findNodeHandle} from 'react-native';
import {isTV} from '../../lib/tv/constants';

const TVFocusGuideView = (RN as any).TVFocusGuideView;

export interface TVFocusGuideProps {
  children: React.ReactNode;
  destinations?: React.RefObject<any>[];
  autoFocus?: boolean;
  enabled?: boolean;
  focusable?: boolean;
  trapFocusLeft?: boolean;
  trapFocusRight?: boolean;
  trapFocusUp?: boolean;
  trapFocusDown?: boolean;
  style?: StyleProp<ViewStyle>;
}

const TVFocusGuideImpl: React.FC<TVFocusGuideProps> = ({
  children,
  destinations,
  autoFocus = false,
  enabled = true,
  focusable,
  trapFocusLeft = false,
  trapFocusRight = false,
  trapFocusUp = false,
  trapFocusDown = false,
  style,
}) => {
  const hasDestinations = Boolean(destinations && destinations.length > 0);
  const [destinationHandles, setDestinationHandles] = React.useState<number[]>(
    [],
  );
  React.useLayoutEffect(() => {
    if (!hasDestinations) {
      return;
    }
    const next = (destinations || [])
      .map(ref => (ref.current ? findNodeHandle(ref.current) : null))
      .filter((handle): handle is number => handle != null);
    setDestinationHandles(previous =>
      previous.length === next.length &&
      previous.every((handle, index) => handle === next[index])
        ? previous
        : next,
    );
  });

  return (
    <TVFocusGuideView
      style={style}
      enabled={enabled}
      focusable={focusable}
      destinations={hasDestinations ? destinationHandles : undefined}
      autoFocus={autoFocus}
      trapFocusLeft={trapFocusLeft}
      trapFocusRight={trapFocusRight}
      trapFocusUp={trapFocusUp}
      trapFocusDown={trapFocusDown}>
      {children}
    </TVFocusGuideView>
  );
};

const MobileFocusGuide = ({children, style}: TVFocusGuideProps) => (
  <View style={style}>{children}</View>
);

export const TVFocusGuide =
  isTV && TVFocusGuideView ? TVFocusGuideImpl : MobileFocusGuide;
