import { StyleSheet, Text } from 'react-native';

export function Note() {
  return <Text style={styles.note}>Nota</Text>;
}

const styles = StyleSheet.create({
  note: { fontSize: 10 },
});
