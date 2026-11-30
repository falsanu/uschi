import { Container } from '@mantine/core';
import Canvas from './Canvas';

// the draw surface: the canvas renders the 192x128 matrix at full
// width; socket and connection handling live in the socket module.
// clearSignal is a counter: every increment wipes the local canvas
// (the display side gets its own clear message). penColor is the
// stroke color the canvas draws with locally and sends along per point.
export function DrawComponent({
  clearSignal = 0,
  penColor = '#FF0000',
}: {
  clearSignal?: number;
  penColor?: string;
}) {
  return (
    <Container px={0}>
      <Canvas clearSignal={clearSignal} penColor={penColor} />
    </Container>
  );
}
