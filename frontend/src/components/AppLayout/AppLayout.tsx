import { useEffect } from 'react';
import { Outlet, NavLink as RouterNavLink, useLocation } from 'react-router-dom';
import {
  AppShell,
  Burger,
  Button,
  Container,
  Group,
  Image,
  NavLink,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import logo from '../../logo.svg';
import { VersionFooter } from '../VersionFooter/VersionFooter';
import { ListeningDot } from './ListeningDot';
import { NAV_ITEMS } from './navigation';

/**
 * The frame around every page: header with the Uschi wordmark and the
 * page links (a burger drawer on narrow screens), the page, the footer.
 */
export function AppLayout() {
  const [opened, { toggle, close }] = useDisclosure();
  const { pathname } = useLocation();

  // a tap in the drawer navigates; the drawer gets out of the way
  useEffect(close, [pathname]);

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 240, breakpoint: 'md', collapsed: { mobile: !opened, desktop: true } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger
              opened={opened}
              onClick={toggle}
              hiddenFrom="md"
              size="sm"
              color="var(--mantine-primary-color-filled)"
              aria-label="Navigation"
            />
            <UnstyledButton
              component={RouterNavLink}
              to="/"
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <Image src={logo} alt="" w={32} h={32} />
              <ListeningDot />
              <Text
                fw={900}
                size="xl"
                variant="gradient"
                gradient={{ from: 'uschi.3', to: 'uschi.7' }}
              >
                Uschi
              </Text>
            </UnstyledButton>
          </Group>
          <Group gap={4} visibleFrom="md" wrap="nowrap">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <Button
                key={to}
                component={RouterNavLink}
                to={to}
                end
                size="compact-md"
                variant={pathname === to ? 'light' : 'subtle'}
                color={pathname === to ? undefined : 'gray'}
                leftSection={<Icon size={16} />}
              >
                {label}
              </Button>
            ))}
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            component={RouterNavLink}
            to={to}
            label={label}
            active={pathname === to}
            leftSection={<Icon size={18} />}
          />
        ))}
      </AppShell.Navbar>

      <AppShell.Main>
        <Container px={0}>
          <Outlet />
          <VersionFooter />
        </Container>
      </AppShell.Main>
    </AppShell>
  );
}
