import { IconPlayerPlay } from '@tabler/icons-react';
import { Button } from '@mantine/core';
import { activateService } from '@/components/ModuleButtons/ModuleButtons';
import { PageSection } from '@/components/PageSection/PageSection';
import { TextDrawPanel } from '@/components/TextDrawPanel/TextDrawPanel';

export function DrawPage() {
  return (
    <PageSection title="Malen & Text" hint="Text und Zeichnung erscheinen live auf der Matrix">
      <Button
        fullWidth
        mb="sm"
        onClick={() => activateService('draw')}
        leftSection={<IconPlayerPlay size={16} />}
      >
        Malen-Modul starten
      </Button>
      <TextDrawPanel />
    </PageSection>
  );
}
