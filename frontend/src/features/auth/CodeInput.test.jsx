import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CodeInput } from './CodeInput.jsx';

function Harness({ spy }) {
  const [code, setCode] = useState('');
  return <CodeInput id="code" value={code} onChange={(next) => { spy(next); setCode(next); }} />;
}

describe('CodeInput', () => {
  it('keeps only digits while typing', async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);
    await userEvent.type(screen.getByLabelText('รหัสยืนยัน 6 หลัก'), '12ab34');
    expect(spy).toHaveBeenLastCalledWith('1234');
    expect(screen.getByLabelText('รหัสยืนยัน 6 หลัก').value).toBe('1234');
  });

  it('turns a pasted code with spaces into 6 digits', async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);
    const input = screen.getByLabelText('รหัสยืนยัน 6 หลัก');
    input.focus();
    await userEvent.paste('048 213');
    expect(spy).toHaveBeenLastCalledWith('048213');
    expect(input.value).toBe('048213');
  });

  it('asks the browser and phone keyboard for a one-time code', () => {
    render(<CodeInput id="code" value="" onChange={() => {}} error="ใส่รหัส 6 หลัก" />);
    const input = screen.getByLabelText('รหัสยืนยัน 6 หลัก');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('ใส่รหัส 6 หลัก').id).toBe(input.getAttribute('aria-describedby'));
  });
});
