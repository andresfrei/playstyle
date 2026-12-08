import { Pressable, Text } from 'react-native';

export function Close({ onPress }: { onPress: () => void }) {
  return (
    <Pressable style={{ width: 30, height: 30 }} onPress={onPress}>
      <Text>x</Text>
    </Pressable>
  );
}
