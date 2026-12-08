import MaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from 'react-native';

export function Title() {
  return (
    <MaskedView maskElement={<Text>Hi</Text>}>
      <LinearGradient colors={['a', 'b']} />
    </MaskedView>
  );
}
