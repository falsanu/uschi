import { Text, Title } from '@mantine/core';
import classes from './Welcome.module.css';

export function Welcome() {
  return (
    <Title className={classes.title} ta="center" mt={30}>
      Welcome to{' '}
      <Text
        inherit
        variant="gradient"
        component="span"
        gradient={{ from: 'uschi.3', to: 'uschi.7' }}
      >
        Uschi
      </Text>
    </Title>
  );
}
