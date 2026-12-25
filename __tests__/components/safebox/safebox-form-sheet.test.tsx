import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import {
  openSafeboxForm,
  SafeboxFormSheet,
  type SafeboxFormMode,
} from '@/components/safebox/safebox-form-sheet';
import { createSafeboxMovement, getSafeboxSummary } from '@/lib/safebox-data';
import type { SafeboxSummary } from '@/types/finance';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock('@/lib/safebox-data', () => ({
  SafeboxRequestError: class extends Error {},
  createSafeboxMovement: jest.fn(),
  getSafeboxSummary: jest.fn(),
}));

/** A device whose main pointer is a finger. */
function setTouchScreen() {
  window.matchMedia = jest.fn((query: string) => ({
    matches: query === '(pointer: coarse)',
  })) as unknown as typeof window.matchMedia;
}

function open(mode: SafeboxFormMode) {
  render(<SafeboxFormSheet />);
  act(() => openSafeboxForm(mode));
}

beforeEach(() => {
  jest.mocked(createSafeboxMovement).mockClear();
});

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

const UNREADABLE = 'Número no válido. Escríbelo así: 1.234,56';

describe('the window for a movement', () => {
  it('starts in Cantidad', () => {
    open('deposit');
    expect(screen.getByLabelText('Cantidad')).toHaveFocus();
  });

  it('shows the keys on its save button', () => {
    open('deposit');
    const save = screen.getByRole('button', { name: 'Guardar ingreso' });
    expect(save.querySelector('kbd')).toBeInTheDocument();
  });

  it('saves once when its button is pressed twice in a row', async () => {
    open('deposit');
    fireEvent.change(screen.getByLabelText('Cantidad'), {
      target: { value: '20' },
    });
    const save = screen.getByRole('button', { name: 'Guardar ingreso' });
    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(createSafeboxMovement).toHaveBeenCalled());
    await act(async () => {});
    expect(createSafeboxMovement).toHaveBeenCalledTimes(1);
  });

  it('stores 1.250,75 as it is written in Spanish', async () => {
    open('deposit');
    fireEvent.change(screen.getByLabelText('Cantidad'), {
      target: { value: '1.250,75' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ingreso' }));

    await waitFor(() =>
      expect(createSafeboxMovement).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 1250.75 }),
      ),
    );
    await act(async () => {});
  });

  it('says at the field that it cannot read the amount', async () => {
    open('withdrawal');
    const amount = screen.getByLabelText('Cantidad');
    fireEvent.change(amount, { target: { value: '1.2345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar retirada' }));

    expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue('1.2345');
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });

  it('stores nothing when the time was typed over the year', async () => {
    open('deposit');
    fireEvent.change(screen.getByLabelText('Cantidad'), {
      target: { value: '20' },
    });
    const date = screen.getByLabelText('Fecha');
    fireEvent.change(date, { target: { value: '0930-12-24' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ingreso' }));

    expect(await screen.findByText('El año no es válido')).toBeInTheDocument();
    expect(date).toHaveFocus();
    expect(createSafeboxMovement).not.toHaveBeenCalled();
  });
});

describe('the cash count', () => {
  let answer: (summary: SafeboxSummary) => void;

  beforeEach(() => {
    jest.mocked(getSafeboxSummary).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
  });

  async function load() {
    await act(async () => answer({ balance: 100 } as SafeboxSummary));
    return screen.getByLabelText('Efectivo contado');
  }

  it('puts the cursor in Efectivo contado when it has loaded', async () => {
    open('count');
    expect(screen.getByRole('dialog')).toHaveFocus();

    expect(await load()).toHaveFocus();
  });

  it('leaves the cursor on the window on a touch screen', async () => {
    setTouchScreen();
    open('count');

    expect(await load()).not.toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('shows the keys on Guardar ajuste, not on Comparar', async () => {
    open('count');
    fireEvent.change(await load(), { target: { value: '90' } });
    const compare = screen.getByRole('button', { name: 'Comparar' });
    expect(compare.querySelector('kbd')).not.toBeInTheDocument();

    fireEvent.click(compare);
    const save = screen.getByRole('button', {
      name: /^Guardar ajuste de .*€$/,
    });
    expect(save.querySelector('kbd')).toBeInTheDocument();
  });

  it('compares 1.250,75 as it is written in Spanish', async () => {
    open('count');
    fireEvent.change(await load(), { target: { value: '1.250,75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }));

    expect(
      screen.getByRole('button', { name: /^Guardar ajuste de 1\.150,75\s€$/ }),
    ).toBeInTheDocument();
  });

  it('says at the field that it cannot read the counted cash', async () => {
    open('count');
    const counted = await load();
    expect(screen.getByRole('button', { name: 'Comparar' })).toBeDisabled();
    fireEvent.change(counted, { target: { value: '1.2345' } });
    act(() => counted.blur());
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }));

    expect(counted).toHaveFocus();
    expect(counted).toBeInvalid();
    expect(counted).toHaveAccessibleDescription(UNREADABLE);
    expect(screen.queryByText('Diferencia')).not.toBeInTheDocument();

    fireEvent.change(counted, { target: { value: '1.234' } });
    expect(screen.queryByText(UNREADABLE)).not.toBeInTheDocument();
  });
});

describe('a save that fails', () => {
  const scrollIntoView = jest.fn();

  beforeEach(() => {
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
    jest.mocked(createSafeboxMovement).mockRejectedValueOnce(new Error());
    jest
      .mocked(getSafeboxSummary)
      .mockResolvedValue({ balance: 100 } as SafeboxSummary);
  });

  it.each([
    ['deposit', 'Cantidad', /^Guardar ingreso$/, 'Nota (opcional)'],
    ['count', 'Efectivo contado', /^Guardar ajuste/, 'Motivo del ajuste'],
  ] as const)(
    'brings its message into view once (%s)',
    async (mode, amountLabel, saveName, noteLabel) => {
      open(mode);
      const amount = await screen.findByLabelText(amountLabel);
      fireEvent.change(amount, { target: { value: '90' } });
      if (mode === 'count') fireEvent.click(screen.getByText('Comparar'));
      fireEvent.click(screen.getByRole('button', { name: saveName }));

      const message = await screen.findByRole('alert');
      await waitFor(() =>
        expect(scrollIntoView.mock.contexts).toEqual([message]),
      );
      expect(amount).toHaveFocus();

      await act(async () =>
        fireEvent.change(screen.getByLabelText(noteLabel), {
          target: { value: 'Del cajero' },
        }),
      );
      expect(message).toBeInTheDocument();
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    },
  );
});
