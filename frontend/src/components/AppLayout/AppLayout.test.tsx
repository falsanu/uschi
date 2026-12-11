import { render, screen } from '@test-utils';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppLayout } from './AppLayout';
import { NAV_ITEMS } from './navigation';

vi.mock('axios', () => ({
  default: { create: () => ({ get: vi.fn(() => new Promise(() => {})) }) },
}));

describe('AppLayout', () => {
  it('links every page and renders the current one', () => {
    const router = createMemoryRouter(
      [{ element: <AppLayout />, children: [{ path: '/tasks', element: <p>Task-Seite</p> }] }],
      { initialEntries: ['/tasks'] }
    );
    render(<RouterProvider router={router} />);

    expect(screen.getByText('Task-Seite')).toBeInTheDocument();
    for (const { label } of NAV_ITEMS) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });
});
