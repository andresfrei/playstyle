import { Image, Pressable, Text, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export function Row({ onPress }: { onPress: () => void }) {
  return (
    <>
      <Pressable accessibilityLabel="Close" onPress={onPress}>
        <Ionicons name="close" />
      </Pressable>
      <Pressable onPress={onPress}>
        <Text>Open</Text>
      </Pressable>
      <TextInput accessibilityLabel="Name" />
      <Image source={{ uri: 'a' }} accessibilityLabel="Map" />
    </>
  );
}
