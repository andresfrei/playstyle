import { View } from 'react-native';
import { Card, CardContent, CardTitle } from './ui';

export function Panel() {
  return (
    <View>
      <Card>
        <CardContent>
          <CardTitle>One card.</CardTitle>
        </CardContent>
      </Card>
    </View>
  );
}
