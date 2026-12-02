import { render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VersionFooter } from './VersionFooter';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('axios', () => ({
  default: {
    create: () => ({ get }),
  },
}));

describe('VersionFooter component', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('shows the version line from GET /api/status', async () => {
    get.mockResolvedValue({ data: { version: '1.0.0' } });
    render(<VersionFooter />);
    expect(await screen.findByText('Uschi v1.0.0')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/api/status');
  });

  it('stays hidden while the API has not answered or has no version', () => {
    get.mockResolvedValue({ data: { version: null } });
    render(<VersionFooter />);
    expect(screen.queryByText(/^Uschi v/)).not.toBeInTheDocument();
  });

  it('stays hidden when the API call fails', () => {
    get.mockRejectedValue(new Error('offline'));
    render(<VersionFooter />);
    expect(screen.queryByText(/^Uschi v/)).not.toBeInTheDocument();
  });
});
