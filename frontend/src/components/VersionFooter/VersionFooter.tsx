import { useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Text } from '@mantine/core';

// the status payload of GET /api/status; the version plus, since #47,
// the Mistral token consumption the endpoint reports
interface StatusData {
  version: string | null;
  mistralTokensToday?: number | null;
  mistralTokensTotal?: number | null;
}

// same-origin by default; VITE_API_BASE retargets for local development
const client = axios.create({ baseURL: import.meta.env.VITE_API_BASE });

// thousands separator the German UI expects: 56789 -> "56.789"
const numberFormat = new Intl.NumberFormat('de-DE');

/**
 * The token part of the footer line: " · Tokens heute: <today> / total:
 * <total>". Empty when the endpoint reports no numbers (nulls while no
 * Mistral call has been counted, or an older Uschi without the fields)
 * - never "undefined", never a crash.
 */
export function tokensSuffix(status: StatusData): string {
  const { mistralTokensToday: today, mistralTokensTotal: total } = status;
  if (
    typeof today !== 'number' ||
    !Number.isFinite(today) ||
    typeof total !== 'number' ||
    !Number.isFinite(total)
  ) {
    return '';
  }
  return ` · Tokens heute: ${numberFormat.format(today)} / total: ${numberFormat.format(total)}`;
}

/**
 * The subtle version line at the bottom of the UschiConfigurator
 * (issue #44): "Uschi v1.0.0", the value from GET /api/status - never
 * hardcoded in the build (ADR-0004). Since #47 it carries the Mistral
 * token consumption when the endpoint reports it. Hidden until the
 * API answers.
 */
export function VersionFooter() {
  const [status, setStatus] = useState<StatusData | null>(null);

  useEffect(() => {
    client
      .get<StatusData>('/api/status')
      .then((response) => setStatus(response.data ?? null))
      .catch((error) => console.error('status GET failed:', error));
  }, []);

  if (!status?.version) {
    return null;
  }

  return (
    <Box p="sm">
      <Text ta="center" size="xs" c="dimmed">
        {`Uschi v${status.version}${tokensSuffix(status)}`}
      </Text>
    </Box>
  );
}
