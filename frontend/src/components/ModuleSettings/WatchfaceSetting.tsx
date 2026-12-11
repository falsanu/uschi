import { useEffect, useState } from 'react';
import { IconEye } from '@tabler/icons-react';
import { Button, Group, SegmentedControl } from '@mantine/core';
import { client } from '@/api';

const WATCHFACE_DATA = [
  { label: 'Digital', value: 'digital' },
  { label: 'Analog', value: 'analog' },
  { label: 'Binär', value: 'binary' },
];

/** The watch face of the "Uhr" module; showing it persists the choice. */
export function WatchfaceSetting() {
  // the last persisted watch face as the selection's starting point
  const [watchface, setWatchface] = useState('digital');

  useEffect(() => {
    client
      .get('/watchface')
      .then((response) => setWatchface(response.data?.watchface ?? 'digital'))
      .catch((error) => console.error('watchface GET failed:', error));
  }, []);

  // persisting the face also starts the watchfaces module: choosing means showing
  const showWatchface = () =>
    client
      .post('/watchface', { watchface })
      .catch((error) => console.error('watchface POST failed:', error));

  return (
    <Group gap="xs">
      <SegmentedControl data={WATCHFACE_DATA} value={watchface} onChange={setWatchface} />
      <Button onClick={showWatchface} leftSection={<IconEye size={16} />}>
        Anzeigen
      </Button>
    </Group>
  );
}
