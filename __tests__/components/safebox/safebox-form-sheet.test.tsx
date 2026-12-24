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

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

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
});
