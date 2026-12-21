import {
  IconActivity,
  IconBackpack,
  IconBallFootball,
  IconBook,
  IconBrandSpotify,
  IconBrush,
  IconBus,
  IconRoute,
  IconCalendarTime,
  IconCamera,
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
import { Button, Divider, Group, Stack } from '@mantine/core';
import { client } from '@/api';

type ServiceButton = {
  service: string;
  label: string;
  icon: typeof IconActivity;
  color?: string;
};

// the module buttons, grouped by what they show; "aus" stands apart
export const SERVICE_GROUPS: Array<{ label: string; buttons: ServiceButton[] }> = [
  {
    label: 'Übersicht',
    buttons: [
      { service: 'hud', label: 'HUD', icon: IconLayoutDashboard },
      { service: 'hudschool', label: 'School', icon: IconSchool },
      { service: 'untis', label: 'Stundenplan', icon: IconCalendarTime },
      { service: 'bvg', label: 'BVG', icon: IconBus },
      { service: 'commute', label: 'Arbeitsweg', icon: IconRoute },
      { service: 'weatherweek', label: 'Wetterwoche', icon: IconCloud },
      { service: 'watchfaces', label: 'Uhr', icon: IconClock },
    ],
  },
  {
    label: 'Zuhause',
    buttons: [
      { service: 'tasks', label: 'Tasks', icon: IconListCheck },
      { service: 'washing', label: 'Waschmaschine', icon: IconWash },
      { service: 'fluidd', label: 'Fluidd', icon: IconPrinter },
      { service: 'webcam', label: 'Druckerkamera', icon: IconCamera },
      { service: 'spotify', label: 'Spotify', icon: IconBrandSpotify },
      { service: 'unifi', label: 'Netz', icon: IconNetwork },
      { service: 'unifidetail', label: 'Netz-Details', icon: IconChartBar },
      { service: 'status', label: 'Status', icon: IconActivity },
    ],
  },
  {
    label: 'News & Spaß',
    buttons: [
      { service: 'newsticker', label: 'News', icon: IconNews },
      { service: 'kidsnews', label: 'Kids-News', icon: IconBackpack },
      { service: 'soccer', label: 'Soccer', icon: IconBallFootball },
      { service: 'wordoftheday', label: 'Wort des Tages', icon: IconBook },
      { service: 'jokeoftheday', label: 'Witz des Tages', icon: IconMoodSmile },
      { service: 'schimpfolino', label: 'Schimpfolino', icon: IconMoodAngry },
    ],
  },
  {
    label: 'Ambiente & Medien',
    buttons: [
      { service: 'lava', label: 'Lava', icon: IconDroplet },
      { service: 'campfire', label: 'Lagerfeuer', icon: IconFlame },
      { service: 'screensaver', label: 'Screensaver', icon: IconMoon },
      { service: 'imageslider', label: 'Images', icon: IconPhoto },
      { service: 'pixelgifs', label: 'GIFs', icon: IconGif },
      { service: 'video', label: 'Video', icon: IconMovie },
      { service: 'draw', label: 'Draw', icon: IconBrush },
    ],
  },
];

const OFF_BUTTON: ServiceButton = { service: 'off', label: 'aus', icon: IconPower, color: 'red' };

export const activateService = async (service: string) => {
  try {
    await client.get(`/startService/${service}`);
  } catch (error) {
    console.error(`starting ${service} failed:`, error);
  }
};

function ServiceButtonRow({ buttons }: { buttons: ServiceButton[] }) {
  return (
    <Group gap="xs">
      {buttons.map(({ service, label, icon: Icon, color }) => (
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
  );
}

/** One tap starts a module on the matrix; quiet dividers name the groups. */
export function ModuleButtons() {
  return (
    <Stack maw={560} p="md" mx="auto" gap="md">
      {SERVICE_GROUPS.map(({ label, buttons }) => (
        <Stack key={label} gap="xs">
          <Divider label={label} labelPosition="left" color="dark.4" />
          <ServiceButtonRow buttons={buttons} />
        </Stack>
      ))}
      <Divider color="dark.4" mt="xs" />
      <ServiceButtonRow buttons={[OFF_BUTTON]} />
    </Stack>
  );
}
