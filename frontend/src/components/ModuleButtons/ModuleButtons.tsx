import {
  IconActivity,
  IconBackpack,
  IconBallFootball,
  IconBook,
  IconBrandSpotify,
  IconBrush,
  IconBus,
  IconCalendarTime,
  IconChartBar,
  IconClock,
  IconCloud,
  IconDroplet,
  IconFlame,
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
  IconWash,
} from '@tabler/icons-react';
import { Box, Button, Group } from '@mantine/core';
import { client } from '@/api';

// the module buttons: one icon per route, "aus" as the red power-off
export const SERVICE_BUTTONS: Array<{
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

const activateService = async (service: string) => {
  try {
    await client.get(`/startService/${service}`);
  } catch (error) {
    console.error(`starting ${service} failed:`, error);
  }
};

/** One tap starts a module on the matrix. */
export function ModuleButtons() {
  return (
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
  );
}
