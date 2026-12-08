import { StyleSheet, View } from 'react-native';

export function Status() {
  return <View style={styles.dot} />;
}

const styles = StyleSheet.create({
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'green' },
});
