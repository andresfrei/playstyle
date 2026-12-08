import { View } from 'react-native';

// The same theme as one object with a light and a dark branch.
const theme = {
  colors: {
    light: { background: '#ffffff', card: '#f6f6f6' },
    dark: { background: '#000000', card: '#111111' },
  },
  radius: { card: 12 },
} satisfies object;

export default function Screen() {
  return <View style={{ backgroundColor: theme.colors.light.background }} />;
}

export { theme };
