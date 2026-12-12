import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResetDialog } from './ResetDialog.jsx';

const setup = (props = {}) => {
  const onReset = vi.fn();
  const onCancel = vi.fn();
  render(<ResetDialog attempt={2} canSave busy={false} onCancel={onCancel} onReset={onReset} {...props} />);
  return { onReset, onCancel };
};

describe('ResetDialog', () => {
  it('shows three choices and the ending attempt', () => {
    setup();
    expect(screen.getByRole('button', { name: 'ยกเลิก' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ไม่บันทึก รีเซ็ตเลย' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'บันทึกแล้วรีเซ็ต' })).toBeTruthy();
    expect(screen.getByText(/รอบที่ 2 จะจบลง/)).toBeTruthy();
  });

  it('sends null map name when blank and the trimmed name otherwise', async () => {
    const user = userEvent.setup();
    const { onReset } = setup();
    await user.type(screen.getByLabelText(/ตั้งชื่อแผนที่/), '  ');
    await user.click(screen.getByRole('button', { name: 'บันทึกแล้วรีเซ็ต' }));
    expect(onReset).toHaveBeenLastCalledWith({ save: true, map_name: null });
    await user.clear(screen.getByLabelText(/ตั้งชื่อแผนที่/));
    await user.type(screen.getByLabelText(/ตั้งชื่อแผนที่/), 'ทางลัด');
    await user.click(screen.getByRole('button', { name: 'บันทึกแล้วรีเซ็ต' }));
    expect(onReset).toHaveBeenLastCalledWith({ save: true, map_name: 'ทางลัด' });
  });

  it('discard sends only save:false', async () => {
    const user = userEvent.setup();
    const { onReset } = setup();
    await user.click(screen.getByRole('button', { name: 'ไม่บันทึก รีเซ็ตเลย' }));
    expect(onReset).toHaveBeenCalledWith({ save: false });
  });

  it('hides save and map name when canSave is false', () => {
    setup({ canSave: false });
    expect(screen.queryByRole('button', { name: 'บันทึกแล้วรีเซ็ต' })).toBeNull();
    expect(screen.queryByLabelText(/ตั้งชื่อแผนที่/)).toBeNull();
  });

  it('disables every button and ignores Escape while busy', () => {
    const { onCancel } = setup({ busy: true });
    for (const name of ['ยกเลิก', 'ไม่บันทึก รีเซ็ตเลย']) {
      expect(screen.getByRole('button', { name }).disabled).toBe(true);
    }
    expect(screen.getByRole('button', { name: /บันทึกแล้วรีเซ็ต/ }).disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
