import { render, screen } from '@test-utils';
import { Welcome } from './Welcome';

describe('Welcome component', () => {
  it('shows the Uschi title', () => {
    render(<Welcome />);
    expect(screen.getByText('Uschi')).toBeInTheDocument();
  });
});
