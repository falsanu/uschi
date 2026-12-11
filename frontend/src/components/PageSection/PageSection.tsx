import { ReactNode } from 'react';
import { Box, Text, Title } from '@mantine/core';

/**
 * One tinted block of a page: title, optional hint line, content. The
 * look every config block had on the old single page.
 */
export function PageSection({
  title,
  hint,
  children,
}: {
  title?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <Box maw={500} p="md" mx="auto" mt="md" bg="var(--mantine-color-uschi-light)">
      {title && <Title order={4}>{title}</Title>}
      {hint && (
        <Text size="sm" mb={5}>
          {hint}
        </Text>
      )}
      {children}
    </Box>
  );
}
