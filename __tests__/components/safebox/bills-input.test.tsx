import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { BillsInput } from '@/components/safebox/bills-input';
import { NO_BILLS } from '@/lib/safebox/bills';
import type { Bills } from '@/types/finance';

const changed = jest.fn();

function Form({ start }: { start?: Partial<Bills> }) {
  const [bills, setBills] = useState<Bills>({ ...NO_BILLS, ...start });
  return (
    <BillsInput
      value={bills}
      onChange={(next) => {
        changed(next);
        setBills(next);
      }}
    />
  );
}

const field = (value: number) =>
  screen.getByRole('textbox', { name: `Billetes de ${value} €` });
const type = (value: number, text: string) =>
  fireEvent.change(field(value), { target: { value: text } });
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const total = () => screen.getByText('Total').parentElement;

beforeEach(() => changed.mockClear());

it('types 12, and the total follows', () => {
  render(<Form start={{ 500: 1 }} />);
  expect(total()).toHaveTextContent('Total500,00€');
  type(50, '12');
  expect(changed).toHaveBeenLastCalledWith({ ...NO_BILLS, 500: 1, 50: 12 });
  expect(total()).toHaveTextContent('Total1.100,00€');
});

it('shows none as an empty field, and an empty field means none', () => {
  render(<Form start={{ 100: 2 }} />);
  expect(field(500)).toHaveValue('');
  expect(field(500)).toHaveAttribute('placeholder', '0');
  type(100, '');
  expect(changed).toHaveBeenLastCalledWith(NO_BILLS);
  expect(field(100)).toHaveValue('');
});

it('goes up and down by one with the arrows and the buttons, from 0 to 999', () => {
  render(<Form start={{ 200: 998 }} />);
  press('Un billete de 200 € más');
  press('Un billete de 200 € más');
  expect(field(200)).toHaveValue('999');
  fireEvent.keyDown(field(200), { key: 'ArrowUp' });
  expect(field(200)).toHaveValue('999');
  fireEvent.keyDown(field(200), { key: 'ArrowDown' });
  expect(field(200)).toHaveValue('998');
  press('Un billete de 500 € menos');
  fireEvent.keyDown(field(500), { key: 'ArrowDown' });
  expect(field(500)).toHaveValue('');
  press('Un billete de 500 € más');
  expect(field(500)).toHaveValue('1');
});

it('goes from value to value with Tab', () => {
  render(<Form />);
  for (const button of screen.getAllByRole('button')) {
    expect(button).toHaveAttribute('tabindex', '-1');
  }
  const fields = screen.getAllByRole('textbox');
  expect(fields).toEqual([500, 200, 100, 50].map(field));
  expect(fields[0]).toHaveAttribute('data-first-field');
});

it('lets the browser offer no old number', () => {
  render(<Form />);
  for (const input of screen.getAllByRole('textbox')) {
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('inputmode', 'numeric');
  }
});

it.each(['1250', '1,5', '-1', 'dos', '3 '])('ignores "%s"', (text) => {
  render(<Form start={{ 50: 3 }} />);
  type(50, text);
  expect(changed).not.toHaveBeenCalled();
  expect(field(50)).toHaveValue('3');
});
