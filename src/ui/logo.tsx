// Sinko's logo (Sinko web/icon.svg and docs/img/logo.svg, the project's mark: see Sinko's TRADEMARK.md): a house under a Wi‑Fi signal, white
// on lagoon. Drawn with react-native-svg from the same paths, so it is sharp at any size. It is decoration: the title next to it names the
// screen, so screen readers skip it.
import Svg, { Path, Rect } from 'react-native-svg';
import { View } from 'react-native';

export const LAGOON = '#0F766E';

export function Logo({ size }: { size: number }) {
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 512 512">
        <Rect width={512} height={512} rx={112} fill={LAGOON} />
        <Path d="M256 208 360 304V412H152V304z" fill="#fff" stroke="#fff" strokeWidth={30} strokeLinejoin="round" />
        <Path d="M230 430V388a26 26 0 0 1 52 0V430z" fill={LAGOON} />
        <Path d="M212.9 163.4A62 62 0 0 1 299.1 163.4M184.6 116.6A116 116 0 0 1 327.4 116.6" fill="none" stroke="#fff" strokeWidth={26}
          strokeLinecap="round" />
      </Svg>
    </View>
  );
}
