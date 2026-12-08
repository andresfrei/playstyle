import { StyleSheet, Text } from 'react-native';

export function Label() {
  return <Text style={styles.label}>Estado</Text>;
}

const styles = StyleSheet.create({
  label: { textTransform: 'uppercase', letterSpacing: 1.5, fontSize: 12 },
});
