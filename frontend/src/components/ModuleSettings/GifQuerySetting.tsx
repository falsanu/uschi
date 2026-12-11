import { useEffect, useState } from 'react';
import { IconSearch } from '@tabler/icons-react';
import { Button, Group, TextInput } from '@mantine/core';
import { client } from '@/api';

/** The Giphy search term of the "GIFs" module; searching persists it. */
export function GifQuerySetting() {
  const [gifQuery, setGifQuery] = useState('');

  // the last searched gif query as the input's starting point
  useEffect(() => {
    client
      .get('/pixelgifs/query')
      .then((response) => setGifQuery(response.data?.query ?? ''))
      .catch((error) => console.error('gif query GET failed:', error));
  }, []);

  // persisting the query also starts the pixelgifs module: searching means showing
  const searchGifs = () =>
    client
      .post('/pixelgifs/query', { query: gifQuery })
      .catch((error) => console.error('gif query POST failed:', error));

  return (
    <Group gap="xs">
      <TextInput
        placeholder="z.B. pixel art"
        value={gifQuery}
        style={{ flex: 1 }}
        onChange={(event) => setGifQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && gifQuery.trim()) {
            searchGifs();
          }
        }}
      />
      <Button
        disabled={!gifQuery.trim()}
        onClick={searchGifs}
        leftSection={<IconSearch size={16} />}
      >
        Suchen
      </Button>
    </Group>
  );
}
