import { Image, type ColorValue } from 'react-native';

const sources = {
  bike: require('./assets/bike.png'), road: require('./assets/road.png'), walk: require('./assets/walk.png'),
  shield: require('./assets/shield.png'), route: require('./assets/route.png'), mountain: require('./assets/mountain.png'),
  search: require('./assets/search.png'), target: require('./assets/target.png'), undo: require('./assets/undo.png'),
  trash: require('./assets/trash.png'), info: require('./assets/info.png'), warning: require('./assets/warning.png'),
  chevron: require('./assets/chevron.png'), bookmark: require('./assets/bookmark.png'), share: require('./assets/share.png'),
  user: require('./assets/user.png'), compass: require('./assets/compass.png'), heart: require('./assets/heart.png'),
  copy: require('./assets/copy.png'), flag: require('./assets/flag.png'), lock: require('./assets/lock.png'),
  plus: require('./assets/plus.png'), close: require('./assets/close.png'), clock: require('./assets/clock.png'),
  check: require('./assets/check.png'), sliders: require('./assets/sliders.png'),
};
export type IconName = keyof typeof sources;

// Bundled, tintable line art; no network, font loading, or native dependency.
export function Icon({ name, size = 22, color = '#10251A' }: { name: IconName; size?: number; color?: ColorValue }) {
  return <Image source={sources[name]} accessible={false} importantForAccessibility="no" style={{ width: size, height: size, tintColor: color }} />;
}

export function RideIllustration() {
  return <Image source={require('./assets/ride-scene.png')} accessible={false} resizeMode="contain" style={{ width: '100%', height: 180 }} />;
}
