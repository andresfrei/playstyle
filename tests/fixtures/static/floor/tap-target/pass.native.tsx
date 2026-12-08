import { Pressable, StyleSheet, Text } from 'react-native';

export function Buttons({ onPress }: { onPress: () => void }) {
  return (
    <>
      <Pressable style={styles.big} onPress={onPress}>
        <Text>Open</Text>
      </Pressable>
      <Pressable style={{ width: 32, height: 32 }} hitSlop={8} onPress={onPress}>
        <Text>x</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  big: { minHeight: 48, minWidth: 48 },
});
