import { PlatformColor, type ColorValue } from 'react-native';

// iOS semantic colours adapt to light/dark mode and accessibility settings on their own.
export const C = {
  accent: '#0A84FF' as ColorValue,
  brand: '#7C3AED' as ColorValue,
  label: PlatformColor('label'),
  secondary: PlatformColor('secondaryLabel'),
  tertiary: PlatformColor('tertiaryLabel'),
  background: PlatformColor('systemBackground'),
  grouped: PlatformColor('systemGroupedBackground'),
  cell: PlatformColor('secondarySystemGroupedBackground'),
  fill: PlatformColor('tertiarySystemFill'),
  fillStrong: PlatformColor('secondarySystemFill'),
  separator: PlatformColor('separator'),
  red: PlatformColor('systemRed'),
  orange: PlatformColor('systemOrange'),
  green: PlatformColor('systemGreen'),
  blue: PlatformColor('systemBlue'),
};

export const MONO = 'Menlo';
