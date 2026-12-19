import { useEffect, useState } from 'react';
import { Box } from '@mantine/core';
import { client } from '@/api';

const REFRESH_MS = 3000;

/**
 * The dot next to the Uschi wordmark (#2): green while she reacts to her
 * wake word, red while she does not (muted, no mic, server unreachable).
 */
export function ListeningDot() {
  const [listening, setListening] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      client
        .get('/api/voice')
        .then((res) => active && setListening(res.data?.listening === true))
        .catch(() => active && setListening(false));
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const label = listening ? 'Uschi hört auf „Hey Uschi“' : 'Uschi hört nicht zu';
  return (
    <Box
      component="span"
      role="img"
      aria-label={label}
      title={label}
      w={10}
      h={10}
      bg={listening ? 'green.6' : 'red.6'}
      style={{ borderRadius: '50%', flexShrink: 0 }}
    />
  );
}
