import {
  IconBrush,
  IconHome,
  IconLayoutDashboard,
  IconListCheck,
  IconMovie,
  IconSettings,
} from '@tabler/icons-react';

// the pages of the frontend, in navigation order. The webserver serves
// index.html for each path (Uschi/src/commands/webserver), keep in step.
export const NAV_ITEMS = [
  { to: '/', label: 'Start', icon: IconHome },
  { to: '/malen', label: 'Malen & Text', icon: IconBrush },
  { to: '/video', label: 'Video', icon: IconMovie },
  { to: '/tasks', label: 'Tasks', icon: IconListCheck },
  { to: '/huds', label: 'HUDs', icon: IconLayoutDashboard },
  { to: '/einstellungen', label: 'Einstellungen', icon: IconSettings },
];
