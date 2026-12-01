import { useState, type ReactNode } from 'react';
import { Pressable, View, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/**
 * A pressable row with a press highlight. The layout lives on an inner View and arrives as
 * `rowStyle`: expo-router's <Link.Trigger> (used for the native context menus) wraps its child in
 * a Slot that throws on an array `style` prop, which left the sidebar rows without layout.
 */
export function PressRow({
  rowStyle,
  pressedStyle,
  children,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  // Not called `style`: <Link.Trigger>'s Slot rejects an array in its child's `style` prop.
  rowStyle?: StyleProp<ViewStyle>;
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
      <View style={[rowStyle, pressed && pressedStyle]}>{children}</View>
    </Pressable>
  );
}
