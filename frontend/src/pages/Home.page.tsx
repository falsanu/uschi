import { Link } from 'react-router-dom';
import { Anchor, Group } from '@mantine/core';
import { UschiConfigurator } from '@/components/UschiConfigurator/UschiConfigurator';
import { Welcome } from '../components/Welcome/Welcome';

export function HomePage() {
  return (
    <>
      <Welcome />
      <Group justify="center" mt="xs">
        <Anchor component={Link} to="/huds" size="sm">
          Eigene HUDs verwalten
        </Anchor>
      </Group>
      <UschiConfigurator />
    </>
  );
}
