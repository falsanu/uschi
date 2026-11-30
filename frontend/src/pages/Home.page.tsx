import { UschiConfigurator } from '@/components/UschiConfigurator/UschiConfigurator';
import { Welcome } from '../components/Welcome/Welcome';

export function HomePage() {
  return (
    <>
      <Welcome />
      <UschiConfigurator />
    </>
  );
}
