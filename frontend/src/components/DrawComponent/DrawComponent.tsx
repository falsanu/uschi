import { useEffect, useState } from 'react';
import { Container } from '@mantine/core';
import { socket } from '../../socket';
import Canvas from './Canvas';
import { ConnectionManager } from './ConnectionManager';
import { ConnectionState } from './ConnectionState';

export function DrawComponent() {
  const [isConnected, setIsConnected] = useState(socket.connected);

  useEffect(() => {
    function onConnect() {
      setIsConnected(true);
    }

    function onDisconnect() {
      setIsConnected(false);
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  return (
    <Container>
      <Canvas socket={socket} />
      <ConnectionState isConnected={isConnected} />
      <ConnectionManager />
    </Container>
  );
}
