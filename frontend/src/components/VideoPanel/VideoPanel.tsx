import { useEffect, useState } from 'react';
import axios from 'axios';
import { Anchor, Button, Group, Image, SimpleGrid, Stack, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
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
  const [cloud, setCloud] = useState<{ name: string; fileId: string }[]>([]);
  const [cloudError, setCloudError] = useState<string | null>(null);

  useEffect(() => {
    client
      .get('/api/video')
      .then((res) => setRecent(res.data.recent ?? []))
      .catch(() => {});
    // Nextcloud folder (#75): only shown when configured on the Pi
    client
      .get('/api/nextcloud/videos')
      .then((res) => setCloud(res.data.videos ?? []))
      .catch((e) => setCloudError(e?.response?.data?.error ?? 'Nextcloud nicht erreichbar'));
  }, []);

  const playCloud = async (name: string) => {
    setCloudError(null);
    try {
      await client.post('/api/nextcloud/play', { name });
    } catch (e: any) {
      setCloudError(e?.response?.data?.error ?? 'Video konnte nicht starten');
    }
  };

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
      {(cloud.length > 0 || cloudError) && (
        <Stack gap={4} mt="sm">
          <Title order={5}>Nextcloud</Title>
          {cloudError && (
            <Text size="sm" c="red">
              {cloudError}
            </Text>
          )}
          <SimpleGrid cols={3} spacing="xs">
            {cloud.map((video) => (
              <UnstyledButton key={video.fileId} onClick={() => playCloud(video.name)}>
                <Image
                  src={`${import.meta.env.VITE_API_BASE ?? ''}/api/nextcloud/preview/${video.fileId}?v=2`}
                  h={64}
                  fit="cover"
                  radius="sm"
                  fallbackSrc="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"
                />
                <Text size="xs" truncate="end">
                  {video.name}
                </Text>
              </UnstyledButton>
            ))}
          </SimpleGrid>
        </Stack>
      )}
    </Stack>
  );
}
