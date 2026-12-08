import { View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Home } from 'lucide-react-native';

export function Bar() {
  return (
    <View>
      <Feather name="map-pin" />
      <Home />
    </View>
  );
}
