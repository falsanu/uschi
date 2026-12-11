import { Link } from 'react-router-dom';
import { Button, Stack, Text, Title } from '@mantine/core';

/** Shown in place of a page that crashed; the navigation stays usable. */
export function PageError() {
  return (
    <Stack maw={500} mx="auto" mt="xl" align="center" gap="xs">
      <Title order={3}>Da ist etwas schiefgegangen</Title>
      <Text size="sm" c="dimmed" ta="center">
        Diese Seite konnte nicht geladen werden. Ist Uschi erreichbar?
      </Text>
      <Button component={Link} to="/" variant="light" mt="sm">
        Zur Startseite
      </Button>
    </Stack>
  );
}
