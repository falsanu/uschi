import { Container } from '@mantine/core';
import Canvas from './Canvas';

// the draw surface: the canvas renders the 192x128 matrix at full
// width; socket and connection handling live in the socket module
export function DrawComponent() {
  return (
    <Container px={0}>
      <Canvas />
    </Container>
  );
}
