import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tour } from './Tour.jsx';

const STEPS = [
  { target: 'a', title: 'ขั้น A', body: 'เอ' },
  { target: 'b', title: 'ขั้น B', body: 'บี' },
  { target: 'c', title: 'ขั้น C', body: 'ซี' },
];
function Host({ steps = STEPS, onStep, onClose, withB = false }) {
  return (
    <>
      <button data-tour="a">เป้า A</button>
      {withB ? <button data-tour="b">เป้า B</button> : null}
      <button data-tour="c">เป้า C</button>
      <Tour steps={steps} onStep={onStep} onClose={onClose} />
    </>
  );
}
const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Tour', () => {
  it('skips missing targets after waiting 1s', async () => {
    render(<Host onClose={vi.fn()} />);
    await flush();
    expect(screen.getByText('1 / 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
    await flush(1000);
    await flush();
    expect(screen.getByText('3 / 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'เสร็จ' })).toBeTruthy();
  });

  it('waits for a target that appears late', async () => {
    const view = render(<Host onClose={vi.fn()} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
    await flush(300);
    view.rerender(<Host onClose={vi.fn()} withB />);
    await flush(100);
    expect(screen.getByText('ขั้น B')).toBeTruthy();
  });

  it('calls onStep before each step', async () => {
    const onStep = vi.fn();
    render(<Host onStep={onStep} onClose={vi.fn()} withB />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
    await flush();
    expect(onStep.mock.calls.map(([s]) => s.target)).toEqual(['a', 'b']);
  });

  it('Esc skips', async () => {
    const onClose = vi.fn();
    render(<Host onClose={onClose} withB />);
    await flush();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith('skip');
  });

  it('arrows move and the last step finishes', async () => {
    const onClose = vi.fn();
    render(<Host onClose={onClose} withB />);
    await flush();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    await flush();
    expect(screen.getByText('2 / 3')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    await flush();
    expect(screen.getByText('1 / 3')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    await flush();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'เสร็จ' }));
    expect(onClose).toHaveBeenCalledWith('done');
  });

  it('back is disabled on the first step', async () => {
    render(<Host onClose={vi.fn()} withB />);
    await flush();
    expect(screen.getByRole('button', { name: 'ย้อน' }).disabled).toBe(true);
  });

  it('keeps focus in the dialog and returns it after close', async () => {
    function Wrap() {
      const [open, setOpen] = useState(false);
      return (<><button data-tour="a" onClick={() => setOpen(true)}>เปิด</button>{open ? <Tour steps={[STEPS[0]]} onClose={() => setOpen(false)} /> : null}</>);
    }
    render(<Wrap />);
    const opener = screen.getByRole('button', { name: 'เปิด' });
    opener.focus();
    fireEvent.click(opener);
    await flush();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'เสร็จ' }));
    await flush();
    expect(document.activeElement).toBe(opener);
  });
});
