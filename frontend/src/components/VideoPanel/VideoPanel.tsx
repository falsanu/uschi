import { useEffect, useState } from 'react';
import axios from 'axios';
import { Anchor, Button, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react';

// same-origin by default, VITE_API_BASE retargets (see UschiConfigurator)
const client = axios.create({ baseURL: import.meta.env.VITE_API_BASE });

/**
 * Video links (#75): paste an http(s) video link (MP4, WebM, HLS, GIF,
 * Nextcloud share link + /download), Uschi plays it once and returns to
 * the module that ran before. The last 5 links are shared via the Pi.
 */
export function VideoPanel() {
  const [url, setUrl] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    client
      .get('/api/video')
      .then((res) => setRecent(res.data.recent ?? []))
      .catch(() => {});
  }, []);

  const play = async (link: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await client.post('/api/video', { url: link });
      setRecent(res.data.recent ?? []);
      setUrl('');
    } catch (e: any) {
      setError(e?.response?.data?.error ?? 'Video konnte nicht starten');
    } finally {
      setBusy(false);
    }
  };

  const stop = () => client.post('/api/video/stop').catch(() => {});

  return (
    <Stack gap="xs">
      <Title order={4}>Video-Link</Title>
      <Text size="sm">Link zu einem Video im Netz (MP4, WebM, HLS, GIF). Kein YouTube.</Text>
      <TextInput
        placeholder="https://…/video.mp4"
        value={url}
        error={error}
        onChange={(e) => setUrl(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && url && play(url)}
      />
      <Group gap="xs">
        <Button loading={busy} disabled={!url} onClick={() => play(url)} leftSection={<IconPlayerPlay size={16} />}>
          Abspielen
        </Button>
        <Button variant="default" onClick={stop} leftSection={<IconPlayerStop size={16} />}>
          Stopp
        </Button>
      </Group>
      {recent.length > 0 && (
        <Stack gap={2}>
          <Text size="xs" c="dimmed">
            Zuletzt gespielt
          </Text>
          {recent.map((link) => (
            <Anchor key={link} size="sm" truncate="end" onClick={() => play(link)}>
              {link}
            </Anchor>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
