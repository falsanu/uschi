import { useEffect, useState } from 'react';
import {
  IconActivity,
  IconBackpack,
  IconBallFootball,
  IconBook,
  IconBrandSpotify,
  IconBrush,
  IconBus,
  IconChartBar,
  IconClock,
  IconDroplet,
  IconFlame,
  IconCloud,
  IconEraser,
  IconEye,
  IconGif,
  IconLayoutDashboard,
  IconListCheck,
  IconMoodAngry,
  IconMoodSmile,
  IconMoon,
  IconMovie,
  IconNetwork,
  IconNews,
  IconPhoto,
  IconPower,
  IconPrinter,
  IconSchool,
  IconCalendarTime,
  IconSearch,
  IconWash,
  IconX,
} from '@tabler/icons-react';
import axios from 'axios';
import {
  Box,
  Button,
  ColorInput,
  Container,
  Group,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { DrawComponent } from '../DrawComponent/DrawComponent';
import { TasksPanel } from '../TasksPanel/TasksPanel';
import { VideoPanel } from '../VideoPanel/VideoPanel';
import { VersionFooter } from '../VersionFooter/VersionFooter';

// same-origin by default: the frontend is served by the uschi webserver
// itself; VITE_API_BASE (e.g. http://klaus.local:3000) retargets every
// request for local development against a deployed Pi
const client = axios.create({ baseURL: import.meta.env.VITE_API_BASE });

// debounce: one POST after typing paused, not one per keystroke
const MESSAGE_DEBOUNCE_MS = 500;

const FONT_DATA = [
  { label: '5x8', value: '5x8' },
  { label: '6x12', value: '6x12' },
  { label: '8x16', value: '8x16' },
];

const ALIGN_DATA = [
  { label: 'Links', value: 'left' },
  { label: 'Mitte', value: 'center' },
  { label: 'Rechts', value: 'right' },
];

const WATCHFACE_DATA = [
  { label: 'Digital', value: 'digital' },
  { label: 'Analog', value: 'analog' },
  { label: 'Binär', value: 'binary' },
];

const COLOR_SWATCHES = [
  '#FFFFFF',
  '#FF0000',
  '#00FF00',
  '#0000FF',
  '#FFFF00',
  '#FF00FF',
  '#00FFFF',
];

// the module buttons: one icon per route, "aus" as the red power-off
const SERVICE_BUTTONS: Array<{
  service: string;
  label: string;
  icon: typeof IconActivity;
  color?: string;
}> = [
  { service: 'hud', label: 'HUD', icon: IconLayoutDashboard },
  { service: 'hudschool', label: 'School', icon: IconSchool },
  { service: 'untis', label: 'Stundenplan', icon: IconCalendarTime },
  { service: 'soccer', label: 'Soccer', icon: IconBallFootball },
  { service: 'bvg', label: 'BVG', icon: IconBus },
  { service: 'fluidd', label: 'Fluidd', icon: IconPrinter },
  { service: 'spotify', label: 'Spotify', icon: IconBrandSpotify },
  { service: 'washing', label: 'Waschmaschine', icon: IconWash },
  { service: 'unifi', label: 'Netz', icon: IconNetwork },
  { service: 'unifidetail', label: 'Netz-Details', icon: IconChartBar },
  { service: 'lava', label: 'Lava', icon: IconDroplet },
  { service: 'campfire', label: 'Lagerfeuer', icon: IconFlame },
  { service: 'newsticker', label: 'News', icon: IconNews },
  { service: 'kidsnews', label: 'Kids-News', icon: IconBackpack },
  { service: 'wordoftheday', label: 'Wort des Tages', icon: IconBook },
  { service: 'tasks', label: 'Tasks', icon: IconListCheck },
  { service: 'imageslider', label: 'Images', icon: IconPhoto },
  { service: 'pixelgifs', label: 'GIFs', icon: IconGif },
  { service: 'weatherweek', label: 'Wetterwoche', icon: IconCloud },
  { service: 'watchfaces', label: 'Uhr', icon: IconClock },
  { service: 'screensaver', label: 'Screensaver', icon: IconMoon },
  { service: 'video', label: 'Video', icon: IconMovie },
  { service: 'schimpfolino', label: 'Schimpfolino', icon: IconMoodAngry },
  { service: 'jokeoftheday', label: 'Witz des Tages', icon: IconMoodSmile },
  { service: 'draw', label: 'Draw', icon: IconBrush },
  { service: 'status', label: 'Status', icon: IconActivity },
  { service: 'off', label: 'aus', icon: IconPower, color: 'red' },
];

export function UschiConfigurator() {
  const [value, setValue] = useState('');
  const [font, setFont] = useState('5x8');
  const [align, setAlign] = useState('left');
  const [color, setColor] = useState('#FFFFFF');
  const [penColor, setPenColor] = useState('#FF0000');
  // bumped by the clear-drawing button; the Canvas wipes itself on change
  const [drawingClearSignal, setDrawingClearSignal] = useState(0);
  const [gifQuery, setGifQuery] = useState('');
  // the last persisted watch face as the selection's starting point
  const [watchface, setWatchface] = useState('digital');

  // the last searched gif query as the input's starting point
  useEffect(() => {
    client
      .get('/pixelgifs/query')
      .then((response) => setGifQuery(response.data?.query ?? ''))
      .catch((error) => console.error('gif query GET failed:', error));
  }, []);

  useEffect(() => {
    client
      .get('/watchface')
      .then((response) => setWatchface(response.data?.watchface ?? 'digital'))
      .catch((error) => console.error('watchface GET failed:', error));
  }, []);

  const activateService = async (service: string) => {
    console.log(service);

    try {
      const response = await client.get(`/startService/${service}`);
      console.log(response);
    } catch (error) {
      console.error(error);
    }
  };

  // persisting the query also starts the pixelgifs module: searching means showing
  const searchGifs = async () => {
    try {
      const response = await client.post('/pixelgifs/query', { query: gifQuery });
      console.log(response);
    } catch (error) {
      console.error('gif query POST failed:', error);
    }
  };

  // persisting the face also starts the watchfaces module: choosing means showing
  const showWatchface = async () => {
    try {
      const response = await client.post('/watchface', { watchface });
      console.log(response);
    } catch (error) {
      console.error('watchface POST failed:', error);
    }
  };

  // styling and text both re-send, so the display previews live while
  // typing or when a style control changes (empty text sends nothing)
  useEffect(() => {
    if (value === '') {
      return;
    }
    const timer = setTimeout(() => {
      client
        .post('/message', { type: 'message', data: value, font, align, color })
        .catch((error) => console.error('message POST failed:', error));
    }, MESSAGE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, font, align, color]);

  const clearText = () => {
    setValue('');
    client
      .post('/message', { type: 'clear', data: 'text' })
      .catch((error) => console.error('clear text failed:', error));
  };

  const clearDrawing = () => {
    setDrawingClearSignal((count) => count + 1);
    client
      .post('/message', { type: 'clear', data: 'drawing' })
      .catch((error) => console.error('clear drawing failed:', error));
  };

  return (
    <>
      <Container>
        <Box maw={500} p="md" mx="auto">
          <Group align="stretch">
            {SERVICE_BUTTONS.map(({ service, label, icon: Icon, color }) => (
              <Button
                key={service}
                color={color}
                onClick={() => activateService(service)}
                leftSection={<Icon size={16} />}
              >
                {label}
              </Button>
            ))}
          </Group>
        </Box>

        <Box style={{ overflow: 'hidden' }}>
          <Box maw={500} p="md" mx="auto" bg="var(--mantine-color-uschi-light)">
            <Title order={4}>Drawing</Title>
            <Text size="sm" mb={5}>
              Write some Text
            </Text>

            <Textarea
              value={value}
              onChange={(event) => {
                setValue(event.currentTarget.value);
              }}
            />

            <Stack gap="xs" mt="xs">
              <SegmentedControl data={FONT_DATA} value={font} onChange={setFont} fullWidth />
              <SegmentedControl data={ALIGN_DATA} value={align} onChange={setAlign} fullWidth />
              <Group grow gap="xs">
                <ColorInput
                  label="Textfarbe"
                  value={color}
                  onChange={setColor}
                  swatches={COLOR_SWATCHES}
                  swatchesPerRow={7}
                />
                <ColorInput
                  label="Stiftfarbe"
                  value={penColor}
                  onChange={setPenColor}
                  swatches={COLOR_SWATCHES}
                  swatchesPerRow={7}
                />
              </Group>
            </Stack>

            <Group grow mt="xs">
              <Button variant="default" onClick={clearText} leftSection={<IconX size={16} />}>
                Text löschen
              </Button>
              <Button
                variant="default"
                onClick={clearDrawing}
                leftSection={<IconEraser size={16} />}
              >
                Zeichnung löschen
              </Button>
            </Group>
            <DrawComponent clearSignal={drawingClearSignal} penColor={penColor} />
          </Box>

          <Box maw={500} p="md" mx="auto" mt="md" bg="var(--mantine-color-uschi-light)">
            <Title order={4}>Pixel GIFs</Title>
            <Text size="sm" mb={5}>
              Giphy-Suche: zeigt die Treffer als GIF-Animation auf der Matrix
            </Text>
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
          </Box>

          <Box maw={500} p="md" mx="auto" mt="md" bg="var(--mantine-color-uschi-light)">
            <Title order={4}>Watch Faces</Title>
            <Text size="sm" mb={5}>
              Uhr-Face auf der Matrix: Auswahl startet das Modul
            </Text>
            <Group gap="xs">
              <SegmentedControl data={WATCHFACE_DATA} value={watchface} onChange={setWatchface} />
              <Button onClick={showWatchface} leftSection={<IconEye size={16} />}>
                Anzeigen
              </Button>
            </Group>
          </Box>

          <Box maw={500} p="md" mx="auto" mt="md" bg="var(--mantine-color-uschi-light)">
            <VideoPanel />
          </Box>

          <Box maw={500} p="md" mx="auto" mt="md" bg="var(--mantine-color-uschi-light)">
            <TasksPanel />
          </Box>
        </Box>

        <VersionFooter />
      </Container>
    </>
  );
}
