import { StyleSheet, View } from 'react-native';
import { Card, CardContent } from './ui';

export function Panel() {
  return (
    <Card>
      <CardContent style={styles.box} />
    </Card>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 8, borderWidth: 1 },
});
