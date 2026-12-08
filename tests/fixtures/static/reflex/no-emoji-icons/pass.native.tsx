import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';

export function Pin() {
  return (
    <View>
      <Feather name="map-pin" />
      <Text>Cerca tuyo</Text>
    </View>
  );
}
