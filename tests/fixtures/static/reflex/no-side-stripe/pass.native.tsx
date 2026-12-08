import { StyleSheet, View } from 'react-native';

export function Note() {
  return <View style={styles.note} />;
}

const styles = StyleSheet.create({
  note: { borderWidth: 1, borderRadius: 8 },
});
