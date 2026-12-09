import { Container } from '@mantine/core';
import { HudsPanel } from '@/components/HudsPanel/HudsPanel';
import { VersionFooter } from '@/components/VersionFooter/VersionFooter';

export function HudsPage() {
  return (
    <Container>
      <HudsPanel />
      <VersionFooter />
    </Container>
  );
}
