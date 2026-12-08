import { StyleSheet, View } from 'react-native';

export function Card() {
  return <View style={styles.card} />;
}

const styles = StyleSheet.create({
  card: { shadowColor: '#000000', shadowRadius: 30, shadowOpacity: 0.3, shadowOffset: { width: 0, height: 10 } },
});
