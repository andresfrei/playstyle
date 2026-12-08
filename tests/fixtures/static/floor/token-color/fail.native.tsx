import { ActivityIndicator, StyleSheet, View } from 'react-native';

export function Box() {
  return (
    <View style={styles.box}>
      <ActivityIndicator color="#ffffff" />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: '#1a7f4b' },
});
