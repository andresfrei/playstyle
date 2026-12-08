import { StyleSheet, Text } from 'react-native';

export function Note() {
  return <Text style={styles.note}>Esto es una nota con bastante texto corrido</Text>;
}

const styles = StyleSheet.create({
  note: { fontSize: 14 },
});
