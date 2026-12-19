import { render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoicePanel } from './VoicePanel';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('axios', () => ({
  default: { create: () => ({ get, post }) },
}));

const READY = {
  configured: true,
  playbackDevice: 'plughw:CARD=Device,DEV=0',
  captureDevice: 'plughw:CARD=Device,DEV=0',
  micProcess: true,
  muted: false,
  sensitivity: 7,
  wakeword: null,
};

describe('VoicePanel', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    get.mockResolvedValue({ data: READY });
  });

  it('makes Uschi say a text', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({ data: { spoken: true } });
    render(<VoicePanel />);
    await user.type(screen.getByPlaceholderText('Was soll Uschi sagen?'), 'Hallo Helena');
    await user.click(screen.getByRole('button', { name: 'Sagen' }));
    expect(post).toHaveBeenCalledWith('/api/say', { text: 'Hallo Helena' });
  });

  it('sends a typed command and shows the answer', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({
      data: { transcript: 'starte Lagerfeuer', reply: 'Okay, ich starte Lagerfeuer.' },
    });
    render(<VoicePanel />);
    await user.type(screen.getByPlaceholderText('Befehl tippen'), 'starte Lagerfeuer{Enter}');
    expect(post).toHaveBeenCalledWith('/api/voice/text', { text: 'starte Lagerfeuer' });
    expect(await screen.findByText('Uschi: Okay, ich starte Lagerfeuer.')).toBeInTheDocument();
  });

  it('starts listening on the Pi', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({ data: { listening: true } });
    render(<VoicePanel />);
    const button = screen.getByRole('button', { name: 'Am Pi zuhören' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(post).toHaveBeenCalledWith('/api/listen');
  });

  it('mutes the mic on the Pi and turns it on again', async () => {
    const user = userEvent.setup();
    post.mockResolvedValueOnce({ data: { ...READY, micProcess: false, muted: true } });
    post.mockResolvedValueOnce({ data: READY });
    render(<VoicePanel />);
    await user.click(await screen.findByRole('button', { name: 'Nicht zuhören' }));
    expect(post).toHaveBeenLastCalledWith('/api/voice/mute', { muted: true });
    const unmute = await screen.findByRole('button', { name: 'Wieder zuhören' });
    expect(screen.getByRole('button', { name: 'Am Pi zuhören' })).toBeDisabled();
    await user.click(unmute);
    expect(post).toHaveBeenLastCalledWith('/api/voice/mute', { muted: false });
    expect(await screen.findByRole('button', { name: 'Nicht zuhören' })).toBeInTheDocument();
  });

  it('sets how easily "Hey Uschi" wakes her', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue({ data: { ...READY, wakeword: 'hey_uschi.onnx' } });
    post.mockResolvedValue({ data: { ...READY, wakeword: 'hey_uschi.onnx', sensitivity: 6 } });
    render(<VoicePanel />);
    const slider = await screen.findByRole('slider');
    expect(slider).toHaveAttribute('aria-valuenow', '7');
    slider.focus();
    await user.keyboard('{ArrowLeft}');
    expect(post).toHaveBeenLastCalledWith('/api/voice/sensitivity', { sensitivity: 6 });
    expect(await screen.findByText(/Empfindlichkeit .*: 6/)).toBeInTheDocument();
  });

  it('warns when the Pi has no USB sound card', async () => {
    get.mockResolvedValue({ data: { ...READY, playbackDevice: null, micProcess: false } });
    render(<VoicePanel />);
    expect(await screen.findByText(/Keine USB-Soundkarte/)).toBeInTheDocument();
  });
});
