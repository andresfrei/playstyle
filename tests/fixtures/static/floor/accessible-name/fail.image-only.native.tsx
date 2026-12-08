import { Image, Pressable } from 'react-native';

export function Row({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress}>
      <Image source={{ uri: 'a' }} />
    </Pressable>
  );
}
