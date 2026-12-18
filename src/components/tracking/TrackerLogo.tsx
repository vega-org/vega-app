import React from 'react';
import {View} from 'react-native';
import Svg, {Path} from 'react-native-svg';

// Brand marks from https://simpleicons.org
const paths: Record<string, string> = {
  "anilist": "M24 17.53v2.421c0 .71-.391 1.101-1.1 1.101h-5l-.057-.165L11.84 3.736c.106-.502.46-.788 1.053-.788h2.422c.71 0 1.1.391 1.1 1.1v12.38H22.9c.71 0 1.1.392 1.1 1.101zM11.034 2.947l6.337 18.104h-4.918l-1.052-3.131H6.019l-1.077 3.131H0L6.361 2.948h4.673zm-.66 10.96-1.69-5.014-1.541 5.015h3.23z",
  "trakt": "m15.082 15.107-.73-.73 9.578-9.583a4.499 4.499 0 0 0-.115-.575L13.662 14.382l1.08 1.08-.73.73-1.81-1.81L23.422 3.144c-.075-.15-.155-.3-.25-.44L11.508 14.377l2.154 2.155-.73.73-7.193-7.199.73-.73 4.309 4.31L22.546 1.86A5.618 5.618 0 0 0 18.362 0H5.635A5.637 5.637 0 0 0 0 5.634V18.37A5.632 5.632 0 0 0 5.635 24h12.732C21.477 24 24 21.48 24 18.37V6.19l-8.913 8.918zm-4.314-2.155L6.814 8.988l.73-.73 3.954 3.96zm1.075-1.084-3.954-3.96.73-.73 3.959 3.96zm9.853 5.688a4.141 4.141 0 0 1-4.14 4.14H6.438a4.144 4.144 0 0 1-4.139-4.14V6.438A4.141 4.141 0 0 1 6.44 2.3h10.387v1.04H6.438c-1.71 0-3.099 1.39-3.099 3.1V17.55c0 1.71 1.39 3.105 3.1 3.105h11.117c1.71 0 3.1-1.395 3.1-3.105v-1.754h1.04v1.754z",
  "myanimelist": "M14.921 6.479c-.82 0-3.683 0-4.947 3.156-.662 1.652-.986 4.812.876 7.886l1.934-1.41s-.767-1.095-1.083-3.191h2.897l.022 3.19h2.604V8.835h-2.581v2.043l-2.46-.023s.413-2.408 2.877-2.336h2.454l-.572-2.04ZM0 6.528v9.624h2.348v-5.84l2.031 2.664 2.047-2.652v5.828h2.336V6.528H6.437L4.368 9.474 2.31 6.528Zm18.447.022v9.583h5.022L24 14.09h-3.232V6.55Z",
  "tmdb": "M5 3.5h14A3.5 3.5 0 0 1 22.5 7v10a3.5 3.5 0 0 1-3.5 3.5H5A3.5 3.5 0 0 1 1.5 17V7A3.5 3.5 0 0 1 5 3.5Zm2.25 4a1.75 1.75 0 1 0 0 3.5h5.5a1.75 1.75 0 1 0 0-3.5h-5.5Zm10 0a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5Zm-10 5.5a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5Zm5 0a1.75 1.75 0 1 0 0 3.5h5a1.75 1.75 0 1 0 0-3.5h-5Z"
};

const malBadgePath =
  'M4.5 2.5H19.5A4.5 4.5 0 0 1 24 7V17A4.5 4.5 0 0 1 19.5 21.5H4.5A4.5 4.5 0 0 1 0 17V7A4.5 4.5 0 0 1 4.5 2.5Z';

const brandColors: Record<string, string> = {
  trakt: '#BD67ED',
  anilist: '#02A9FF',
  myanimelist: '#355EC9',
  tmdb: '#01B4E4',
};

export function TrackerLogo({id, size = 24}: {id: string; size?: number}) {
  if (id === 'combined-anime') return <View style={{flexDirection: 'row', alignItems: 'center', gap: 4}}>
    <TrackerLogo id="myanimelist" size={size}/><TrackerLogo id="anilist" size={size}/>
  </View>;
  if (id === 'myanimelist') return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d={malBadgePath} fill={brandColors.myanimelist} />
    <Path
      d={paths.myanimelist}
      fill="#FFFFFF"
      transform="translate(1.92 2.21) scale(0.84)"
    />
  </Svg>;
  return paths[id] ? <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      d={paths[id]}
      fill={brandColors[id] || '#638AE7'}
      fillRule={id === 'tmdb' ? 'evenodd' : undefined}
      clipRule={id === 'tmdb' ? 'evenodd' : undefined}
    />
  </Svg> : null;
}
