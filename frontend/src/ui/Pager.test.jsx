import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pager } from './Pager.jsx';

describe('Pager', () => {
  it('is hidden when everything fits on one page', () => {
    const { container } = render(<Pager page={1} pageSize={10} total={10} onChange={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the range and disables "previous" on the first page', () => {
    render(<Pager page={1} pageSize={10} total={95} onChange={() => {}} />);
    expect(screen.getByText('1–10 จาก 95')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'หน้าก่อน' }).disabled).toBe(true);
  });

  it('goes back to page 1 when the page size changes', async () => {
    const onChange = vi.fn();
    render(<Pager page={4} pageSize={10} total={95} onChange={onChange} />);
    await userEvent.selectOptions(screen.getByRole('combobox'), '50');
    expect(onChange).toHaveBeenCalledWith({ page: 1, pageSize: 50 });
  });
});
