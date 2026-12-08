import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

export function Fade() {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
  }, [opacity]);
  return null;
}
