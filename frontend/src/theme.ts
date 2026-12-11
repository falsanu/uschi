import { createTheme, MantineColorsTuple } from '@mantine/core';

// Uschi blue from the app icon: #36A9E8 (shade 5) down to the display
// header's own 0x075078 (shade 9). See docs/Uschi-Design/app-icon.
const uschi: MantineColorsTuple = [
  '#e4f4fc',
  '#c4e6f8',
  '#94d1f3',
  '#64bced',
  '#45afea',
  '#36a9e8',
  '#1f93d2',
  '#1679b0',
  '#0f6191',
  '#075078',
];

export const theme = createTheme({
  primaryColor: 'uschi',
  primaryShade: 5,
  colors: { uschi },
  // black lettering on solid blue, as in the iOS app
  autoContrast: true,
});
