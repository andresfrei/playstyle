import { StyleSheet, Text } from 'react-native';

export function Title() {
  return <Text style={styles.title}>Hola</Text>;
}

const styles = StyleSheet.create({
  title: { fontFamily: 'Inter', fontSize: 18 },
});
