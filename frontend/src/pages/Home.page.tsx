import { ModuleButtons } from '@/components/ModuleButtons/ModuleButtons';
import { Welcome } from '@/components/Welcome/Welcome';

export function HomePage() {
  return (
    <>
      <Welcome />
      <ModuleButtons />
    </>
  );
}
