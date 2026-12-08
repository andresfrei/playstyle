import { StyleSheet, Text } from 'react-native';
import { colors } from './tokens';

export function Note() {
  return <Text style={styles.note}>Hola</Text>;
}

const styles = StyleSheet.create({
  note: { color: colors.pale, backgroundColor: colors.paper },
});
