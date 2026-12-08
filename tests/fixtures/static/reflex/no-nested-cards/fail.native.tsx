import { StyleSheet, View } from 'react-native';

export function Panel() {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.card} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 8, backgroundColor: 'white' },
  row: { flexDirection: 'row' },
});
