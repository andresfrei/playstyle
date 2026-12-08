import { StyleSheet, View } from 'react-native';

export function Card() {
  return <View style={styles.card} />;
}

const styles = StyleSheet.create({
  card: { shadowColor: '#00ffcc', shadowRadius: 20, shadowOpacity: 0.8, shadowOffset: { width: 0, height: 0 } },
});
