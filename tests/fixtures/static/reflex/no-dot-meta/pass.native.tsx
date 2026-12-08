import { StyleSheet, View } from 'react-native';

export function Avatar() {
  return <View style={styles.avatar} />;
}

const styles = StyleSheet.create({
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'gray' },
});
