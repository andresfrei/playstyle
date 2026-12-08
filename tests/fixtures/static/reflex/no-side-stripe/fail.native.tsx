import { StyleSheet, View } from 'react-native';

export function Note() {
  return <View style={styles.note} />;
}

const styles = StyleSheet.create({
  note: { borderLeftWidth: 4, borderRadius: 8, backgroundColor: 'white' },
});
