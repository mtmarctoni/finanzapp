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
import { createSafeboxMovement } from '@/lib/safebox-data';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock('@/lib/safebox-data', () => ({
  SafeboxRequestError: class extends Error {},
  createSafeboxMovement: jest.fn(),
  getSafeboxSummary: jest.fn(),
}));

function open(mode: SafeboxFormMode) {
  render(<SafeboxFormSheet />);
  act(() => openSafeboxForm(mode));
}

describe('the window for a movement', () => {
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
