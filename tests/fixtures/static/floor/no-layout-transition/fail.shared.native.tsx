import { useAnimatedStyle } from 'react-native-reanimated';

export function useBox(h: { value: number }) {
  return useAnimatedStyle(() => ({ height: h.value * 2 }));
}
