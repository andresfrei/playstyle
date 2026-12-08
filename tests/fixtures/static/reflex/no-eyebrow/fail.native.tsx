import { StyleSheet, Text, View } from 'react-native';

export function Head() {
  return (
    <View>
      <Text style={styles.eyebrow}>PASO 1</Text>
      <Text accessibilityRole="header">Datos</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { letterSpacing: 1 },
});
