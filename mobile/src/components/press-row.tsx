import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Pressable with a press highlight that does not use a style function. expo-router's
 * <Link asChild> (used for native context menus) merges props into its child and breaks
 * `style={({ pressed }) => …}`, which made rows lose their layout.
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
      }}
      style={StyleSheet.flatten([style, pressed && pressedStyle])}>
      {children}
    </Pressable>
  );
}
