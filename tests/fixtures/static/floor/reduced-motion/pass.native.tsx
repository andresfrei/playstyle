import { useEffect } from 'react';
import { useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

export function Fade() {
  const reduce = useReducedMotion();
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.value = reduce ? 1 : withTiming(1);
  }, [reduce, opacity]);
  return null;
}
