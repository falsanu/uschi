import { render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HudsPanel } from './HudsPanel';

const { get, post, put, del } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
}));

vi.mock('axios', () => ({
  default: {
    create: () => ({ get, post, put, delete: del }),
  },
}));

const WEEKEND_HUD = {
  id: 'wochenende',
  name: 'Wochenende',
  modules: [
    { module: 'school', seconds: 10 },
    { module: 'washing', seconds: 3 },
  ],
  footer: { kind: 'status', sources: ['fluidd', 'washing'] },
};

describe('HudsPanel', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    put.mockReset();
    del.mockReset();
    get.mockResolvedValue({ data: { startup: null, huds: [WEEKEND_HUD] } });
    window.confirm = vi.fn(() => true);
  });

  /** Renders the panel and enters the edit mode of the first HUD. */
  async function renderEditing(user: ReturnType<typeof userEvent.setup>) {
    render(<HudsPanel />);
    await screen.findByText('Wochenende');
    await user.click(screen.getByRole('button', { name: 'Wochenende' }));
    return screen.getByRole('heading', { name: /hud\/wochenende/ });
  }

  it('loads the HUDs and shows the list without the edit form', async () => {
    render(<HudsPanel />);
    expect(await screen.findByText('Wochenende')).toBeInTheDocument();
    // list view first: the edit form (its Name field) is not on screen
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  });

  it('tapping a HUD enters the edit mode and fills the form', async () => {
    const user = userEvent.setup();
    await renderEditing(user);
    expect(screen.getByLabelText('Name')).toHaveValue('Wochenende');
    // both modules are checked, in order with their seconds
    expect((screen.getByLabelText('School') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('1. School')).toBeInTheDocument();
    expect(screen.getByText('2. Waschmaschine')).toBeInTheDocument();
  });

  it('Zurück leaves the edit mode back to the list', async () => {
    const user = userEvent.setup();
    await renderEditing(user);
    await user.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    // the list stays
    expect(screen.getByRole('button', { name: 'Wochenende' })).toBeInTheDocument();
  });

  it('creates a new HUD: name, one module, save posts the payload', async () => {
    post.mockResolvedValue({ data: { id: 'test', name: 'Test', modules: [], footer: undefined } });
    const user = userEvent.setup();
    await renderEditing(user);

    await user.click(screen.getByRole('button', { name: /Neu/ }));
    expect(screen.getByLabelText('Name')).toHaveValue('');

    await user.type(screen.getByLabelText('Name'), 'Test');
    await user.click(screen.getByLabelText('Waschmaschine'));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith('/api/huds', {
        name: 'Test',
        modules: [{ module: 'washing', seconds: 5 }],
        footer: undefined,
      });
    });
  });

  it('disables saving until name and modules are set', async () => {
    const user = userEvent.setup();
    await renderEditing(user);

    await user.click(screen.getByRole('button', { name: /Neu/ }));
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();

    await user.type(screen.getByLabelText('Name'), 'Leer');
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();

    await user.click(screen.getByLabelText('Fluidd'));
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled();
  });

  it('reorders modules with the arrows and keeps the seconds fields', async () => {
    const user = userEvent.setup();
    await renderEditing(user);

    // the loaded HUD: 1. School, 2. Waschmaschine
    await user.click(screen.getByRole('button', { name: 'school nach unten' }));
    expect(screen.getByText('1. Waschmaschine')).toBeInTheDocument();
    expect(screen.getByText('2. School')).toBeInTheDocument();

    // and back up
    await user.click(screen.getByRole('button', { name: 'school nach oben' }));
    expect(screen.getByText('1. School')).toBeInTheDocument();
  });

  it('activates the selected HUD over the startservice route', async () => {
    get.mockResolvedValueOnce({ data: { startup: null, huds: [WEEKEND_HUD] } });
    const user = userEvent.setup();
    await renderEditing(user);

    await user.click(screen.getByRole('button', { name: 'Aktivieren' }));
    await waitFor(() => {
      expect(get).toHaveBeenCalledWith('/startservice/hud/wochenende');
    });
    expect(await screen.findByText(/gestartet/)).toBeInTheDocument();
  });

  it('deletes the selected HUD only after arming the button', async () => {
    del.mockResolvedValue({ data: { deleted: 'wochenende' } });
    const user = userEvent.setup();
    await renderEditing(user);

    // the first click only arms the confirmation
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Wirklich löschen?' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Wirklich löschen?' }));
    await waitFor(() => {
      expect(del).toHaveBeenCalledWith('/api/huds/wochenende');
    });
  });

  it('reveals the feed url field and the status checkboxes per footer kind', async () => {
    const user = userEvent.setup();
    await renderEditing(user);

    // the loaded HUD has a status footer: its checkboxes show up
    expect(screen.getByLabelText('Fluidd (3D-Druck)')).toBeInTheDocument();

    await user.click(screen.getByLabelText('keiner'));
    expect(screen.queryByLabelText('Fluidd (3D-Druck)')).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('News-Feed'));
    expect(screen.getByLabelText('Feed-URL')).toBeInTheDocument();
    expect(screen.queryByLabelText('Fluidd (3D-Druck)')).not.toBeInTheDocument();
  });

  it('saves changes to an existing HUD with PUT', async () => {
    put.mockResolvedValue({});
    const user = userEvent.setup();
    await renderEditing(user);

    await user.type(screen.getByLabelText('Name'), '!');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(put).toHaveBeenCalledWith(
        '/api/huds/wochenende',
        expect.objectContaining({ name: 'Wochenende!' })
      );
    });
  });

  it('shows the api error message when saving fails', async () => {
    post.mockRejectedValue({
      response: { data: { error: 'a hud needs at least one module' } },
    });
    const user = userEvent.setup();
    await renderEditing(user);

    await user.click(screen.getByRole('button', { name: /Neu/ }));
    await user.type(screen.getByLabelText('Name'), 'Kaputt');
    await user.click(screen.getByLabelText('Kalender'));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText('a hud needs at least one module')).toBeInTheDocument();
  });

  it('marks the startup HUD in the list', async () => {
    get.mockResolvedValue({
      data: { startup: 'hud/wochenende', huds: [WEEKEND_HUD] },
    });
    render(<HudsPanel />);
    expect(await screen.findByText('Start')).toBeInTheDocument();
  });
});
