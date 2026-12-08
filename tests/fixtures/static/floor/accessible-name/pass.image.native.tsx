import { Image, Pressable } from 'react-native';

export function Avatar({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityLabel="Open profile" onPress={onPress}>
      <Image source={{ uri: 'a' }} />
    </Pressable>
  );
}
