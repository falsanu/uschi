import { render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ListeningDot } from './ListeningDot';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('axios', () => ({
  default: { create: () => ({ get }) },
}));

describe('ListeningDot', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('says that the wake word is active', async () => {
    get.mockResolvedValue({ data: { listening: true } });
    render(<ListeningDot />);
    expect(await screen.findByLabelText('Uschi hört auf „Hey Uschi“')).toBeInTheDocument();
  });

  it('turns red when the server stops answering', async () => {
    get.mockResolvedValueOnce({ data: { listening: true } });
    get.mockImplementation(async () => {
      throw new Error('offline');
    });
    render(<ListeningDot />);
    await screen.findByLabelText('Uschi hört auf „Hey Uschi“');
    expect(
      await screen.findByLabelText('Uschi hört nicht zu', {}, { timeout: 4500 })
    ).toBeInTheDocument();
  });
});
