import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';

import { Combobox } from '@/components/ui/combobox';

const OPTIONS = ['Salario', 'Vivienda', 'Comida'];

const onChange = jest.fn();

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  onChange.mockClear();
});

function renderField(props: Partial<React.ComponentProps<typeof Combobox>>) {
  render(
    <Combobox
      id="categoria"
      options={OPTIONS}
      value=""
      onChange={onChange}
      {...props}
    />,
  );
  return screen.getByRole('combobox');
}

const search = () => screen.getByPlaceholderText('Buscar...');

describe('the saved option', () => {
  it.each(['Vivienda', ' Vivienda '])(
    'is the first choice, so Enter right after opening changes nothing (%p)',
    (value) => {
      fireEvent.click(renderField({ value }));
      expect(screen.getByRole('option', { selected: true })).toHaveTextContent(
        'Vivienda',
      );
      fireEvent.keyDown(search(), { key: 'Enter' });
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('Vivienda');
    },
  );
});

describe('typing on the closed field', () => {
  it('opens with the typed letter as the search', () => {
    const field = renderField({ value: 'Vivienda' });
    expect(fireEvent.keyDown(field, { key: 'c' })).toBe(false);
    expect(search()).toHaveValue('c');
    expect(search()).toHaveFocus();
    expect((search() as HTMLInputElement).selectionStart).toBe(1);
    expect((search() as HTMLInputElement).selectionEnd).toBe(1);
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('keeps a second letter typed at once', () => {
    const field = renderField({});
    fireEvent.keyDown(field, { key: 'c' });
    fireEvent.keyDown(field, { key: 'o' });
    expect(search()).toHaveValue('co');
  });

  it('opens with a capital letter', () => {
    fireEvent.keyDown(renderField({}), { key: 'C', shiftKey: true });
    expect(search()).toHaveValue('C');
  });

  it('opens with ArrowDown, on the saved option', () => {
    const field = renderField({ value: 'Vivienda' });
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(false);
    expect(search()).toHaveValue('');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent(
      'Vivienda',
    );
  });

  it.each([
    { key: 'c', metaKey: true },
    { key: 'c', ctrlKey: true },
    { key: 'c', altKey: true },
    { key: ' ' },
    { key: 'Tab' },
  ])('leaves %p to the browser', (init) => {
    expect(fireEvent.keyDown(renderField({}), init)).toBe(true);
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('is a Tab stop in Safari too', () => {
    expect(renderField({})).toHaveAttribute('tabindex', '0');
  });

  it('forgets the search after Esc', () => {
    const field = renderField({});
    fireEvent.keyDown(field, { key: 'c' });
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(screen.queryByRole('option')).toBeNull();
    fireEvent.click(field);
    expect(search()).toHaveValue('');
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });
});

describe('a new name', () => {
  it('does not win over a real option', () => {
    fireEvent.click(renderField({}));
    fireEvent.change(search(), { target: { value: 'co' } });
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual(
      ['Comida', 'Crear "co"'],
    );
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('Comida');
  });

  it('is taken when no option matches', () => {
    fireEvent.click(renderField({}));
    fireEvent.change(search(), { target: { value: 'Regalos' } });
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('Regalos');
  });

  it('is the first choice with preferTyped', () => {
    fireEvent.click(renderField({ preferTyped: true }));
    fireEvent.change(search(), { target: { value: 'co' } });
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('co');
  });
});

describe('Cmd+Enter in an open list', () => {
  const save = jest.fn();

  beforeEach(() => {
    save.mockClear();
    window.addEventListener('keydown', save);
  });
  afterEach(() => window.removeEventListener('keydown', save));

  const pressSave = () =>
    fireEvent.keyDown(search(), { key: 'Enter', metaKey: true });

  it.each([{ metaKey: true }, { ctrlKey: true }])(
    'picks nothing in an untouched list, closes it and lets the form save (%p)',
    (modifier) => {
      fireEvent.click(renderField({}));
      fireEvent.pointerMove(screen.getByRole('option', { name: 'Comida' }));
      expect(fireEvent.keyDown(search(), { key: 'Enter', ...modifier })).toBe(
        false,
      );
      expect(onChange).not.toHaveBeenCalled();
      expect(screen.queryByRole('option')).toBeNull();
      expect(save).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [{ key: 'ArrowDown' }, 'Comida'],
    [{ key: 'ArrowUp' }, 'Salario'],
    [{ key: 'Home' }, 'Salario'],
    [{ key: 'End' }, 'Comida'],
    [{ key: 'n', ctrlKey: true }, 'Comida'],
    [{ key: 'k', ctrlKey: true }, 'Salario'],
  ])('takes the option you moved to with %p', (move, option) => {
    fireEvent.click(renderField({ value: 'Vivienda' }));
    fireEvent.keyDown(search(), move);
    pressSave();
    expect(onChange).toHaveBeenCalledWith(option);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('is untouched again after it was closed', () => {
    const field = renderField({});
    fireEvent.click(field);
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'Escape' });
    fireEvent.click(field);
    pressSave();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes the option you searched for', () => {
    fireEvent.keyDown(renderField({}), { key: 'v' });
    pressSave();
    expect(onChange).toHaveBeenCalledWith('Vivienda');
  });

  it('saves nothing while the options for your search are loading', () => {
    renderField({ loading: true });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'c' });
    save.mockClear();
    expect(pressSave()).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(search()).toHaveValue('c');
  });

  it('closes an untouched list that is loading, and lets the form save', () => {
    fireEvent.click(renderField({ loading: true }));
    pressSave();
    expect(screen.queryByPlaceholderText('Buscar...')).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('takes the option you searched for once the options are there', () => {
    const field = (loading: boolean) => (
      <Combobox
        options={loading ? [] : OPTIONS}
        value="Vivienda"
        onChange={onChange}
        loading={loading}
      />
    );
    const { rerender } = render(field(true));
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'c' });
    rerender(field(false));
    pressSave();
    expect(onChange).toHaveBeenCalledWith('Comida');
  });
});

describe('Tab in an open list', () => {
  const press = (init: object) => fireEvent.keyDown(search(), init);

  // The browser goes on from the field that has the focus.
  const expectLeft = (field: HTMLElement) => {
    expect(screen.queryByPlaceholderText('Buscar...')).toBeNull();
    expect(field).toHaveFocus();
  };

  it.each([{ key: 'Tab' }, { key: 'Tab', shiftKey: true }])(
    'takes the option you searched for (%p)',
    (tab) => {
      const field = renderField({});
      fireEvent.keyDown(field, { key: 'v' });
      expect(press(tab)).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('Vivienda');
      expectLeft(field);
    },
  );

  it('takes the option you moved to', () => {
    const field = renderField({ value: 'Vivienda' });
    fireEvent.click(field);
    press({ key: 'ArrowDown' });
    expect(press({ key: 'Tab' })).toBe(true);
    expect(onChange).toHaveBeenCalledWith('Comida');
    expectLeft(field);
  });

  it('takes a new name', () => {
    const field = renderField({});
    fireEvent.click(field);
    fireEvent.change(search(), { target: { value: 'Regalos' } });
    expect(press({ key: 'Tab' })).toBe(true);
    expect(onChange).toHaveBeenCalledWith('Regalos');
    expectLeft(field);
  });

  it('changes nothing in a list that was only opened', () => {
    const field = renderField({ value: 'Vivienda' });
    fireEvent.click(field);
    fireEvent.pointerMove(screen.getByRole('option', { name: 'Comida' }));
    expect(press({ key: 'Tab' })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    expectLeft(field);
  });
});

describe('Tab before the options are there', () => {
  const onSubmit = jest.fn((event: React.SyntheticEvent) =>
    event.preventDefault(),
  );

  /** Types, leaves with Tab, and gives a way to let the options come. */
  function leaveEarly(typed: string, preferTyped = false) {
    const form = (options?: string[]) => (
      <form onSubmit={onSubmit}>
        <Combobox
          id="categoria"
          options={options ?? []}
          value="Vivienda"
          onChange={onChange}
          loading={!options}
          preferTyped={preferTyped}
        />
        <input aria-label="Nota" />
        <button type="submit">Guardar</button>
      </form>
    );
    onSubmit.mockClear();
    const { rerender } = render(form());
    const field = screen.getByRole('combobox');
    fireEvent.click(field);
    fireEvent.change(search(), { target: { value: typed } });
    expect(fireEvent.keyDown(search(), { key: 'Tab' })).toBe(true);
    expect(field).toHaveFocus();
    expect(screen.queryByPlaceholderText('Buscar...')).toBeNull();
    act(() => screen.getByLabelText('Nota').focus());
    return { field, arrive: (options: string[]) => rerender(form(options)) };
  }

  it.each([
    ['co', false, 'Comida'],
    ['co', true, 'co'],
    ['comida', true, 'Comida'],
    ['Regalos', false, 'Regalos'],
  ])('%p waits for them (preferTyped %p) and is %p', (typed, prefer, taken) => {
    const { field, arrive } = leaveEarly(typed, prefer);
    expect(field).toHaveTextContent(typed);
    expect(onChange).not.toHaveBeenCalled();

    arrive(OPTIONS);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(taken);
    expect(screen.getByLabelText('Nota')).toHaveFocus();
  });

  it('stays as it was typed when no options came', () => {
    const { arrive } = leaveEarly('Ana');
    arrive([]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('Ana');
  });

  it('does not save the form without the text', () => {
    const { field, arrive } = leaveEarly('co');
    fireEvent.click(screen.getByText('Guardar'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(field).toHaveFocus();

    arrive(OPTIONS);
    fireEvent.click(screen.getByText('Guardar'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows the text again when you go back to the list', () => {
    const { field } = leaveEarly('co');
    fireEvent.keyDown(field, { key: 'm' });
    expect(search()).toHaveValue('com');
  });
});

describe('the focus', () => {
  // Radix gives the focus back in a timer.
  const afterClosing = async () => {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  };

  it('can be put on the field through its ref', () => {
    const ref = createRef<HTMLButtonElement>();
    const field = renderField({ ref });
    act(() => ref.current?.focus());
    expect(field).toHaveFocus();
  });

  it('is on the field again right after Enter, for a fast next key', () => {
    const field = renderField({});
    fireEvent.keyDown(field, { key: 'v' });
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(field).toHaveFocus();
  });

  it('goes back to the field when the list closes', async () => {
    const field = renderField({});
    fireEvent.click(field);
    fireEvent.keyDown(search(), { key: 'Escape' });
    await afterClosing();
    expect(field).toHaveFocus();
  });

  it('stays in another field that took it while the list was closing', async () => {
    render(<input aria-label="Nota" />);
    fireEvent.click(renderField({}));
    fireEvent.keyDown(search(), { key: 'Enter', metaKey: true });
    act(() => screen.getByLabelText('Nota').focus());
    await afterClosing();
    expect(screen.getByLabelText('Nota')).toHaveFocus();
  });
});
