import { View } from 'react-native';
import { ActionButton } from './ActionButton';

export function Screen() {
  return (
    <View>
      <ActionButton label="Seguir" variant="primary" onPress={() => {}} />
      <ActionButton label="Guardar" variant="primary" onPress={() => {}} />
    </View>
  );
}
