import { WatchfaceSetting } from '@/components/ModuleSettings/WatchfaceSetting';
import { PageSection } from '@/components/PageSection/PageSection';

export function WatchfacePage() {
  return (
    <PageSection
      title="Uhr"
      hint="Uhr-Face auf der Matrix: Anzeigen speichert und startet das Modul"
    >
      <WatchfaceSetting />
    </PageSection>
  );
}
