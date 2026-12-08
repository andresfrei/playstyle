import { useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

export function useGrow() {
  const scale = useSharedValue(1);
  const open = () => {
    scale.value = withSpring(1.2);
    scale.value = withTiming(1);
  };
  return open;
}
