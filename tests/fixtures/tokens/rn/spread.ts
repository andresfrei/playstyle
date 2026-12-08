import { shared } from './shared';

export const lightColors = { background: '#ffffff', text: '#111111' };

export const darkColors = { ...lightColors, background: '#000000' };

export const brandColors = { ...shared, ...{ inline: '#fff' }, accent: '#ffcc00' };

export const loopColors = { ...loopColors, a: '#abcdef' };
