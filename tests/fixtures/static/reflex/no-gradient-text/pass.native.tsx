import MaskedView from '@react-native-masked-view/masked-view';
import { Text, View } from 'react-native';

export function Title() {
  return (
    <MaskedView maskElement={<Text>Hi</Text>}>
      <View />
    </MaskedView>
  );
}
