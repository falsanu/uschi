import { GifQuerySetting } from '@/components/ModuleSettings/GifQuerySetting';
import { WatchfaceSetting } from '@/components/ModuleSettings/WatchfaceSetting';
import { PageSection } from '@/components/PageSection/PageSection';

export function SettingsPage() {
  return (
    <>
      <PageSection
        title="Uhr"
        hint="Uhr-Face auf der Matrix: Anzeigen speichert und startet das Modul"
      >
        <WatchfaceSetting />
      </PageSection>
      <PageSection
        title="Pixel GIFs"
        hint="Giphy-Suche: zeigt die Treffer als GIF-Animation auf der Matrix"
      >
        <GifQuerySetting />
      </PageSection>
    </>
  );
}
