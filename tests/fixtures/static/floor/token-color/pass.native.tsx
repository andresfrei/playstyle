import { StyleSheet, View } from 'react-native';
import { colors } from './theme';

export function Box() {
  return <View style={styles.box} />;
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.paper, borderColor: colors.ink },
});
