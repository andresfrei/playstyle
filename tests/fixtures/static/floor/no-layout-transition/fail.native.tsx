import { useAnimatedStyle, withTiming } from 'react-native-reanimated';

export function useGrow(w: { value: number }) {
  return useAnimatedStyle(() => ({ width: withTiming(w.value) }));
}
