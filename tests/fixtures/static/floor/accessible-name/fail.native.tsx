import { Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export function Row({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress}>
      <Ionicons name="close" />
    </Pressable>
  );
}
