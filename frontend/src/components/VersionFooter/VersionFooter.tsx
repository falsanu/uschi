import { useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Text } from '@mantine/core';

// the status payload of GET /api/status; only the version matters here
interface StatusData {
  version: string | null;
}

// same-origin by default; VITE_API_BASE retargets for local development
const client = axios.create({ baseURL: import.meta.env.VITE_API_BASE });

/**
 * The subtle version line at the bottom of the UschiConfigurator
 * (issue #44): "Uschi v1.0.0", the value from GET /api/status - never
 * hardcoded in the build (ADR-0004). Hidden until the API answers.
 */
export function VersionFooter() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    client
      .get<StatusData>('/api/status')
      .then((response) => setVersion(response.data?.version ?? null))
      .catch((error) => console.error('status GET failed:', error));
  }, []);

  if (!version) {
    return null;
  }

  return (
    <Box p="sm">
      <Text ta="center" size="xs" c="dimmed">
        Uschi v{version}
      </Text>
    </Box>
  );
}
