import { View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { IconButton } from '../ui/icon-button';
import { ProfileIcon } from './profile-icons';

export function Bar() {
  return (
    <View>
      <Feather name="map-pin" />
      <IconButton />
      <ProfileIcon />
    </View>
  );
}
