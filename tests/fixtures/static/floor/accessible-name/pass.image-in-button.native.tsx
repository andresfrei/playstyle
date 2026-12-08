import { Image, Pressable, Text } from 'react-native';
import { ActionButton } from './ActionButton';

export function Row({ onPress }: { onPress: () => void }) {
  return (
    <>
      <Pressable onPress={onPress}>
        <Image source={{ uri: 'a' }} />
        <Text>Open</Text>
      </Pressable>
      <ActionButton onPress={onPress}>
        <Image source={{ uri: 'b' }} />
      </ActionButton>
    </>
  );
}
