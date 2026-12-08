import { useAnimatedStyle } from 'react-native-reanimated';

export function useBox(layout: { value: { width: number; height: number } }, o: { value: number }) {
  return useAnimatedStyle(() => {
    const { width, height } = layout.value;
    const area = width * height;
    return { opacity: o.value, width: 100, transform: [{ scale: area > 0 ? 1 : 0 }] };
  });
}
