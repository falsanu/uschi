import { PageSection } from '@/components/PageSection/PageSection';
import { TextDrawPanel } from '@/components/TextDrawPanel/TextDrawPanel';

export function DrawPage() {
  return (
    <PageSection title="Malen & Text" hint="Text und Zeichnung erscheinen live auf der Matrix">
      <TextDrawPanel />
    </PageSection>
  );
}
