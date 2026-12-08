import { useAnimatedStyle, withTiming } from 'react-native-reanimated';

export function useFade(x: { value: number }) {
  return useAnimatedStyle(() => ({ opacity: withTiming(1), transform: [{ translateX: x.value }] }));
}
