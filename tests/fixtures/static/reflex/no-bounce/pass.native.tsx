import { Animated, Easing } from 'react-native';

export const fade = (v: Animated.Value) =>
  Animated.timing(v, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true });
