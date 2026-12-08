import { StyleSheet, View } from 'react-native';
import { spacing } from './tokens';

export function Box() {
  return <View style={styles.box} />;
}

const styles = StyleSheet.create({
  box: { padding: spacing.md, marginBottom: 0 },
});
