import '@mantine/core/styles.css';

import { MantineProvider } from '@mantine/core';
import { theme } from '../src/theme';

export const parameters = {
  layout: 'fullscreen',
  options: {
    showPanel: false,
  },
};

// No storybook-dark-mode addon: it has no Storybook 9 release (v4 targets
// Storybook 8, v5 targets Storybook 10). Stories render with Mantine's
// default color scheme instead of following the Storybook toolbar toggle.
export const decorators = [
  (renderStory: any) => <MantineProvider theme={theme}>{renderStory()}</MantineProvider>,
];
