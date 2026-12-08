import { StyleSheet, Text } from 'react-native';

export function Clock() {
  return <Text style={styles.time}>12:30</Text>;
}

const styles = StyleSheet.create({
  time: { fontVariant: ['tabular-nums'] },
});
