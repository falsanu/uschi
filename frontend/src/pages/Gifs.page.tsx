import { GifQuerySetting } from '@/components/ModuleSettings/GifQuerySetting';
import { PageSection } from '@/components/PageSection/PageSection';

export function GifsPage() {
  return (
    <PageSection
      title="GIF-Suche"
      hint="Giphy-Suche: zeigt die Treffer als GIF-Animation auf der Matrix"
    >
      <GifQuerySetting />
    </PageSection>
  );
}
