import { useEffect, useState } from 'react';
import axios from 'axios';
import { Box, Button, Container, Group, Space, Text, Textarea, Title } from '@mantine/core';
import { DrawComponent } from '../DrawComponent/DrawComponent';
import { TasksPanel } from '../TasksPanel/TasksPanel';

// same-origin: the frontend is served by the uschi webserver itself
const client = axios.create();

// debounce: one POST after typing paused, not one per keystroke
const MESSAGE_DEBOUNCE_MS = 500;

export function UschiConfigurator() {
  const [value, setValue] = useState('');
  const activateService = async (service: string) => {
    console.log(service);

    try {
      const response = await client.get(`/startService/${service}`);
      console.log(response);
    } catch (error) {
      console.error(error);
    }
  };

  useEffect(() => {
    if (value === '') {
      return;
    }
    const timer = setTimeout(() => {
      client
        .post('/message', { type: 'message', data: value })
        .catch((error) => console.error('message POST failed:', error));
    }, MESSAGE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <>
      <Container>
        <Box maw={500} p="md" mx="auto">
          <Group align="stretch">
            <Button onClick={() => activateService('hud')}>HUD</Button>
            <Button onClick={() => activateService('hudschool')}>School</Button>
            <Button onClick={() => activateService('soccer')}>Soccer</Button>
            <Button onClick={() => activateService('bvg')}>BVG</Button>
            <Button onClick={() => activateService('fluidd')}>Fluidd</Button>
            <Button onClick={() => activateService('newsticker')}>News</Button>
            <Button onClick={() => activateService('tasks')}>Tasks</Button>
            <Button onClick={() => activateService('imageslider')}>Images </Button>

            <Button onClick={() => activateService('screensaver')}>Screensaver </Button>
            <Button onClick={() => activateService('video')}>Video</Button>
            <Button onClick={() => activateService('schimpfolino')}>Schimpfolino</Button>

            <Button onClick={() => activateService('off')}>aus</Button>
          </Group>
        </Box>

        <Box style={{ overflow: 'hidden' }}>
          <Box maw={500} p="md" mx="auto" bg="var(--mantine-color-blue-light)">
            <Title order={4}>Drawing</Title>
            <Button onClick={() => activateService('draw')}>Draw</Button>
            <Space h="md" />
            <Text size="sm" mb={5}>
              Write some Text
            </Text>

            <Group grow wrap="nowrap">
              <Textarea
                value={value}
                onChange={(event) => {
                  setValue(event.currentTarget.value);
                }}
              />
            </Group>
            <Button mb={5} w="100%" onClick={() => setValue('')}>
              clear
            </Button>
            <DrawComponent />
          </Box>

          <Box maw={500} p="md" mx="auto" mt="md" bg="var(--mantine-color-blue-light)">
            <TasksPanel />
          </Box>
        </Box>
      </Container>
    </>
  );
}
