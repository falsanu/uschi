import { render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tokensSuffix, VersionFooter } from './VersionFooter';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('axios', () => ({
  default: {
    create: () => ({ get }),
  },
}));

describe('tokensSuffix', () => {
  it('formats today and total with thousands separators', () => {
    expect(
      tokensSuffix({ version: null, mistralTokensToday: 1234, mistralTokensTotal: 56789 })
    ).toBe(' · Tokens heute: 1.234 / total: 56.789');
  });

  it('is empty for nulls or missing token numbers', () => {
    expect(tokensSuffix({ version: null })).toBe('');
    expect(
      tokensSuffix({ version: null, mistralTokensToday: null, mistralTokensTotal: 56789 })
    ).toBe('');
    expect(tokensSuffix({ version: null, mistralTokensToday: Number.NaN })).toBe('');
  });
});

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

  it('appends the token numbers when the endpoint reports them', async () => {
    get.mockResolvedValue({
      data: { version: '1.2.0', mistralTokensToday: 1234, mistralTokensTotal: 56789 },
    });
    render(<VersionFooter />);
    expect(
      await screen.findByText('Uschi v1.2.0 · Tokens heute: 1.234 / total: 56.789')
    ).toBeInTheDocument();
  });

  it('shows only the version when the token numbers are null', async () => {
    get.mockResolvedValue({
      data: { version: '1.2.0', mistralTokensToday: null, mistralTokensTotal: null },
    });
    render(<VersionFooter />);
    expect(await screen.findByText('Uschi v1.2.0')).toBeInTheDocument();
    expect(screen.queryByText(/Tokens heute/)).not.toBeInTheDocument();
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
