import { StyleSheet, View } from 'react-native';

export function Box() {
  return <View style={styles.box} />;
}

const styles = StyleSheet.create({
  box: { padding: 16, borderRadius: 8 },
});
