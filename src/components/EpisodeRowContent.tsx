import EpisodeThumbnail from './EpisodeThumbnail';
import React, {useEffect, useRef, useState} from 'react';
import {TouchableOpacity, useWindowDimensions, View} from 'react-native';
import Text from './ui/Text';
import {isTV} from '../lib/tv';

const MAX_DESCRIPTION_LINES = 2;
const MORE_GAP = 4;
const ELLIPSIS_CHAR = '…';
const DEFAULT_MORE_WIDTH_BASE = 38;
const ELLIPSIS_RESERVE_BASE = 14;
const MIN_AVG_CHAR_WIDTH = 4;
const DEFAULT_AVG_CHAR_WIDTH = 6.5;
const MAX_REFINE_STEPS = 6;
const TRAILING_ELLIPSIS_RE = /(?:\u2026|\.{3})\s*$/;

export type MeasuredTextLine = {
  text: string;
  x: number;
  y: number;
  width: number;
};

export type MorePlacementResult =
  | {status: 'fit'; left: number; top: number}
  | {status: 'trim'; nextDescription: string}
  | {status: 'none'};

export const computeTruncatedDescriptionFromLines = ({
  baseDescription,
  sourceEndsWithEllipsis,
  lines,
  descriptionWidth,
  moreWidth,
  ellipsisReserve,
}: {
  baseDescription: string;
  sourceEndsWithEllipsis: boolean;
  lines: MeasuredTextLine[];
  descriptionWidth: number;
  moreWidth: number;
  ellipsisReserve: number;
}): {truncated: boolean; visibleDescription: string} => {
  if (!baseDescription) {
    return {truncated: false, visibleDescription: ''};
  }
  if (lines.length === 0) {
    return {
      truncated: sourceEndsWithEllipsis,
      visibleDescription: baseDescription,
    };
  }

  const truncated = lines.length > MAX_DESCRIPTION_LINES || sourceEndsWithEllipsis;
  if (!truncated) {
    return {truncated: false, visibleDescription: baseDescription};
  }

  const maxLineIndex = Math.min(MAX_DESCRIPTION_LINES, lines.length) - 1;
  const prefix = lines
    .slice(0, maxLineIndex)
    .map(line => line.text)
    .join('');
  const lastLine = lines[maxLineIndex];
  const maxLastLineWidth = Math.max(
    0,
    descriptionWidth - moreWidth - MORE_GAP - ellipsisReserve,
  );

  let trimmedLastLine = lastLine.text.trimEnd();
  if (lastLine.width > maxLastLineWidth && trimmedLastLine.length > 0) {
    if (maxLastLineWidth <= 0) {
      trimmedLastLine = '';
    } else {
      const ratio = maxLastLineWidth / lastLine.width;
      const keepChars = Math.max(
        0,
        Math.floor(lastLine.text.length * ratio) - 1,
      );
      trimmedLastLine = lastLine.text.slice(0, keepChars).trimEnd();
    }
  }

  const combined = (prefix + trimmedLastLine).trimEnd();
  return {
    truncated: true,
    visibleDescription:
      combined.length > 0 ? combined : baseDescription.slice(0, 1),
  };
};

export const computeMorePlacement = ({
  lines,
  visibleDescription,
  descriptionWidth,
  moreWidth,
  canTrim,
}: {
  lines: MeasuredTextLine[];
  visibleDescription: string;
  descriptionWidth: number;
  moreWidth: number;
  canTrim: boolean;
}): MorePlacementResult => {
  if (descriptionWidth <= 0 || lines.length === 0) {
    return {status: 'none'};
  }

  const lastLine = lines[lines.length - 1];
  const rawLeft = Math.ceil(lastLine.x + lastLine.width + MORE_GAP);
  const overflowPx = rawLeft + moreWidth - descriptionWidth;

  if (overflowPx > 0 && canTrim && visibleDescription.length > 1) {
    const avgCharWidth =
      lastLine.text.length > 0 && lastLine.width > 0
        ? Math.max(MIN_AVG_CHAR_WIDTH, lastLine.width / lastLine.text.length)
        : DEFAULT_AVG_CHAR_WIDTH;
    const charsToRemove = Math.max(1, Math.ceil(overflowPx / avgCharWidth) + 1);
    const targetLength = Math.max(1, visibleDescription.length - charsToRemove);
    let nextDescription = visibleDescription.slice(0, targetLength).trimEnd();
    if (nextDescription === visibleDescription) {
      nextDescription = visibleDescription
        .slice(0, visibleDescription.length - 1)
        .trimEnd();
    }
    return {
      status: 'trim',
      nextDescription:
        nextDescription.length > 0
          ? nextDescription
          : visibleDescription.slice(0, 1),
    };
  }

  if (rawLeft + moreWidth > descriptionWidth) {
    return {
      status: 'fit',
      left: Math.max(0, descriptionWidth - moreWidth),
      top: Math.floor(lastLine.y),
    };
  }

  return {
    status: 'fit',
    left: rawLeft,
    top: Math.floor(lastLine.y),
  };
};

type EpisodeRowContentProps = {
  title: string;
  description?: string;
  image?: string;
  fallbackImage?: string;
  compactThumbnail?: boolean;
  thumbnail?: React.ReactNode;
  accentColor: string;
  textColor: string;
  mutedTextColor: string;
  onShowDetailsPressIn?: () => void;
  onShowDetails?: () => void;
};

export const getValidImageUri = (image?: string): string | undefined => {
  const value = image?.trim();
  return value && /^https?:\/\//i.test(value) ? value : undefined;
};

export const hasEpisodeMetadata = ({
  description,
  image,
}: Pick<EpisodeRowContentProps, 'description' | 'image'>): boolean =>
  Boolean(description?.trim() || getValidImageUri(image));

const EpisodeRowContent = ({
  title,
  description,
  image,
  fallbackImage,
  compactThumbnail = false,
  thumbnail,
  accentColor,
  textColor,
  mutedTextColor,
  onShowDetailsPressIn,
  onShowDetails,
}: EpisodeRowContentProps) => {
  const imageUri = getValidImageUri(image);
  const fallbackImageUri = getValidImageUri(fallbackImage);
  const {fontScale: rawFontScale} = useWindowDimensions();
  const fontScale = Math.max(1, rawFontScale || 1);
  const canShowMore = !isTV && Boolean(onShowDetails);
  const descriptionText = description?.trim() ?? '';
  const sourceEndsWithEllipsis = Boolean(
    descriptionText && TRAILING_ELLIPSIS_RE.test(descriptionText),
  );
  const baseDescription = sourceEndsWithEllipsis
    ? descriptionText.replace(TRAILING_ELLIPSIS_RE, '').trimEnd()
    : descriptionText;
  const [descriptionTruncated, setDescriptionTruncated] = useState(
    canShowMore && sourceEndsWithEllipsis,
  );
  const [visibleDescription, setVisibleDescription] = useState(
    canShowMore ? baseDescription : descriptionText,
  );
  const [descriptionWidth, setDescriptionWidth] = useState(0);
  const [measuredMoreWidth, setMeasuredMoreWidth] = useState<number | null>(
    null,
  );
  const [morePosition, setMorePosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const hasMeasuredRef = useRef(false);
  const refineCountRef = useRef(0);
  const visibleLinesRef = useRef<{
    text: string;
    lines: MeasuredTextLine[];
  } | null>(null);

  const moreWidth =
    measuredMoreWidth ?? Math.ceil(DEFAULT_MORE_WIDTH_BASE * fontScale);
  const ellipsisReserve = Math.ceil(ELLIPSIS_RESERVE_BASE * fontScale);
  const renderedVisibleText = `${visibleDescription}${
    canShowMore && descriptionTruncated ? ELLIPSIS_CHAR : ''
  }`;

  useEffect(() => {
    hasMeasuredRef.current = false;
    refineCountRef.current = 0;
    visibleLinesRef.current = null;
    setDescriptionTruncated(canShowMore && sourceEndsWithEllipsis);
    setVisibleDescription(canShowMore ? baseDescription : descriptionText);
    setMorePosition(null);
  }, [baseDescription, canShowMore, descriptionText, sourceEndsWithEllipsis]);

  const applyPlacement = (
    lines: MeasuredTextLine[],
    textForPlacement: string,
    activeMoreWidth: number,
  ) => {
    const placement = computeMorePlacement({
      lines,
      visibleDescription: textForPlacement,
      descriptionWidth,
      moreWidth: activeMoreWidth,
      canTrim: refineCountRef.current < MAX_REFINE_STEPS,
    });
    if (placement.status === 'trim') {
      refineCountRef.current += 1;
      setMorePosition(null);
      setVisibleDescription(placement.nextDescription);
      return;
    }
    if (placement.status === 'none') {
      setMorePosition(null);
      return;
    }
    setMorePosition(current =>
      current?.left === placement.left && current?.top === placement.top
        ? current
        : {left: placement.left, top: placement.top},
    );
  };

  return (
    <>
      {thumbnail ?? (
        <EpisodeThumbnail
          uri={imageUri}
          fallbackUri={fallbackImageUri}
          compact={compactThumbnail}
          accentColor={accentColor}
        />
      )}
      <View className="min-w-0 flex-1">
        <Text
          role="titleMedium"
          numberOfLines={descriptionText ? 1 : 2}
          style={{color: textColor}}>
          {title}
        </Text>
        {descriptionText ? (
          <View
            onLayout={event => {
              const width = Math.floor(event.nativeEvent.layout.width);
              if (width <= 0 || width === descriptionWidth) {
                return;
              }
              if (descriptionWidth > 0) {
                visibleLinesRef.current = null;
              }
              hasMeasuredRef.current = false;
              refineCountRef.current = 0;
              setMorePosition(null);
              setDescriptionWidth(width);
            }}
            style={{marginTop: 2, position: 'relative'}}>
            <Text
              role="bodySmall"
              numberOfLines={MAX_DESCRIPTION_LINES}
              textBreakStrategy="simple"
              onTextLayout={event => {
                const lines = event.nativeEvent.lines as MeasuredTextLine[];
                visibleLinesRef.current = {
                  text: renderedVisibleText,
                  lines,
                };
                if (!canShowMore || !descriptionTruncated) {
                  setMorePosition(null);
                  return;
                }
                if (!hasMeasuredRef.current) {
                  return;
                }
                applyPlacement(lines, visibleDescription, moreWidth);
              }}
              style={{color: mutedTextColor}}>
              {renderedVisibleText}
            </Text>
            {canShowMore && descriptionTruncated && morePosition ? (
              <TouchableOpacity
                accessibilityLabel={`Show full description for ${title}`}
                accessibilityRole="button"
                focusable
                hitSlop={8}
                onLayout={event => {
                  const nextMoreWidth = Math.ceil(
                    event.nativeEvent.layout.width,
                  );
                  if (nextMoreWidth <= 0) {
                    return;
                  }
                  if (nextMoreWidth !== measuredMoreWidth) {
                    setMeasuredMoreWidth(nextMoreWidth);
                  }
                  if (
                    morePosition.left + nextMoreWidth > descriptionWidth &&
                    visibleLinesRef.current?.text === renderedVisibleText
                  ) {
                    applyPlacement(
                      visibleLinesRef.current.lines,
                      visibleDescription,
                      nextMoreWidth,
                    );
                  }
                }}
                onPressIn={onShowDetailsPressIn}
                onPress={event => {
                  event.stopPropagation();
                  onShowDetails?.();
                }}
                style={{
                  left: morePosition.left,
                  position: 'absolute',
                  top: morePosition.top,
                  zIndex: 2,
                }}>
                <Text
                  role="bodySmall"
                  numberOfLines={1}
                  style={{color: mutedTextColor, fontWeight: '700'}}>
                  more
                </Text>
              </TouchableOpacity>
            ) : null}
            {canShowMore && descriptionWidth > 0 ? (
              <Text
                accessible={false}
                pointerEvents="none"
                role="bodySmall"
                textBreakStrategy="simple"
                onTextLayout={event => {
                  const lines = event.nativeEvent.lines as MeasuredTextLine[];
                  hasMeasuredRef.current = true;
                  refineCountRef.current = 0;
                  const result = computeTruncatedDescriptionFromLines({
                    baseDescription,
                    sourceEndsWithEllipsis,
                    lines,
                    descriptionWidth,
                    moreWidth,
                    ellipsisReserve,
                  });
                  const nextText = result.visibleDescription;
                  const textUnchanged =
                    nextText === visibleDescription &&
                    result.truncated === descriptionTruncated;

                  setDescriptionTruncated(current =>
                    current === result.truncated ? current : result.truncated,
                  );
                  setVisibleDescription(current =>
                    current === nextText ? current : nextText,
                  );

                  if (!result.truncated) {
                    setMorePosition(null);
                    return;
                  }

                  const targetRenderedText = `${nextText}${ELLIPSIS_CHAR}`;
                  if (
                    textUnchanged &&
                    visibleLinesRef.current?.text === targetRenderedText
                  ) {
                    applyPlacement(
                      visibleLinesRef.current.lines,
                      nextText,
                      moreWidth,
                    );
                    return;
                  }

                  setMorePosition(null);
                }}
                style={{
                  color: 'transparent',
                  left: 0,
                  opacity: 0.01,
                  position: 'absolute',
                  top: 0,
                  width: descriptionWidth,
                }}>
                {baseDescription}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </>
  );
};

export default EpisodeRowContent;
