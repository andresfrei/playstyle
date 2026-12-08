// A React Native theme: light and dark objects, plus plain scales.
export const lightColors = {
  // Page background.
  background: '#FBF7F1',
  text: '#2b2118',
  primary: 'rgb(23, 128, 58)',
  border: 'red',
} as const;

export const darkColors = {
  background: '#1d1a17',
  text: '#f3ece3',
  primary: '#6fc07f',
};

export const colors = {
  accent: '#ffcc00', // Marks what matters.
  dark: '#26292d',
  groundLight: '#f4efe3',
  groundDark: '#15181b',
  'surface/100': '#ffffff',
  fromCode: computeColor(),
  fromName: lightColors.text,
};

export const spacing = { xs: 4, sm: 8, md: 16, 4: 24 } as const;

export const radius = { sm: 4, md: 8 };

export const fontSize = { body: 15, title: 22 };

export const lineHeight = { body: 22 };

export const fonts = { title: 'Barlow Condensed', text: 'Barlow' };

export const unrelated = { foo: 'bar' };

export const greenSpaceLabels = { plaza: 'Plaza' };

function computeColor() {
  return '#000';
}
