import { useState, type ReactNode } from 'react';
import { Pressable, View, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/**
 * A pressable row with a press highlight. The layout lives on an inner View: expo-router's
 * <Link asChild> / <Link.Trigger> (used for the native context menus) merges its own props into
 * the Pressable and dropped the row's style in release builds, so icon and title ended up stacked.
 */
export function PressRow({
  style,
  pressedStyle,
  children,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      {...rest}
      onPressIn={(e: GestureResponderEvent) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        setPressed(false);
        onPressOut?.(e);
      }}>
      <View style={[style, pressed && pressedStyle]}>{children}</View>
    </Pressable>
  );
}
