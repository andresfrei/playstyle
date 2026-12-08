import { StyleSheet, Text } from 'react-native';
import { type } from './theme';

export function Title() {
  return <Text style={styles.title}>Hola</Text>;
}

const styles = StyleSheet.create({
  title: { fontFamily: type.family, fontSize: type.lg },
});
