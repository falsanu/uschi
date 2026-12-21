import {
  IconBrush,
  IconClock,
  IconGif,
  IconHome,
  IconLayoutDashboard,
  IconListCheck,
  IconMicrophone,
  IconMovie,
  IconRoute,
} from '@tabler/icons-react';

// the pages of the frontend, in navigation order. The webserver serves
// index.html for each path (Uschi/src/commands/webserver), keep in step.
export const NAV_ITEMS = [
  { to: '/', label: 'Start', icon: IconHome },
  { to: '/video', label: 'Videos', icon: IconMovie },
  { to: '/weg', label: 'Weg', icon: IconRoute },
  { to: '/tasks', label: 'Tasks', icon: IconListCheck },
  { to: '/huds', label: 'HUDs', icon: IconLayoutDashboard },
  { to: '/malen', label: 'Malen & Text', icon: IconBrush },
  { to: '/uhr', label: 'Uhr', icon: IconClock },
  { to: '/gifs', label: 'GIF-Suche', icon: IconGif },
  { to: '/sprechen', label: 'Sprechen', icon: IconMicrophone },
];
