import { Animated, Easing } from 'react-native';

export const pop = (v: Animated.Value) =>
  Animated.timing(v, { toValue: 1, duration: 400, easing: Easing.bounce, useNativeDriver: true });
