import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { TrialEntry } from './TrialEntry.jsx';

const auth = vi.hoisted(() => ({ current: null }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../../lib/useSite.js', () => ({ useSite: () => ({ site: { maintenance: false } }) }));

const show = () => render(
  <MemoryRouter initialEntries={['/login']}>
    <Routes>
      <Route path="/login" element={<TrialEntry />} />
      <Route path="/console" element={<p>คอนโซล</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('TrialEntry', () => {
  it('on 409 refreshes /me before going to the console', async () => {
    const order = [];
    auth.current = {
      startTrial: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 409 })),
      refresh: vi.fn(async () => { order.push('refresh'); }),
    };
    show();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใช้แบบ guest' }));
    await screen.findByText('คอนโซล');
    order.push('navigated');
    expect(order).toEqual(['refresh', 'navigated']);
  });
  it('shows the API message on 429', async () => {
    auth.current = { startTrial: vi.fn().mockRejectedValue(Object.assign(new Error('ลองใหม่ภายหลัง'), { status: 429 })), refresh: vi.fn() };
    show();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใช้แบบ guest' }));
    await waitFor(() => expect(screen.getByText('ลองใหม่ภายหลัง')).toBeTruthy());
  });
});
