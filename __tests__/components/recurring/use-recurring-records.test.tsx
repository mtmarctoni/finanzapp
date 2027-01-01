import { act, renderHook, waitFor } from '@testing-library/react';

import { useRecurringRecords } from '@/components/recurring/use-recurring-records';
import { notifyEntriesChanged } from '@/hooks/use-entries-changed';

import { payment } from './payment';

const mockToast = jest.fn();
jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));

const GYM = payment();
const fetchMock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockResolvedValue({ ok: true, json: async () => [GYM] });
  global.fetch = fetchMock;
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function deleteGym(answer: boolean) {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(answer);
  const { result } = renderHook(() => useRecurringRecords());
  await waitFor(() => expect(result.current.recurringRecords).toEqual([GYM]));
  fetchMock.mockClear();

  let deleted: boolean | undefined;
  await act(async () => {
    deleted = await result.current.deleteRecord(GYM);
  });
  return { confirm, deleted };
}

it('names the record in the question, and sends nothing after a no', async () => {
  const { confirm, deleted } = await deleteGym(false);

  expect(confirm).toHaveBeenCalledWith(
    '¿Eliminar "Gimnasio"? También desaparece de los meses anteriores, y sus registros se quedan. Si ya no viene, mejor páusalo o ponle un final.',
  );
  expect(deleted).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('deletes the record by its id after a yes', async () => {
  const { deleted } = await deleteGym(true);

  expect(deleted).toBe(true);
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/recurring',
    expect.objectContaining({
      method: 'DELETE',
      body: JSON.stringify({ id: 'r1' }),
    }),
  );
});

it('loads again when the entries change, as after "Deshacer" in Mes', async () => {
  const { result } = renderHook(() => useRecurringRecords());
  await waitFor(() => expect(result.current.recurringRecords).toEqual([GYM]));
  const later = payment({ next_dates: ['2027-02-07'] });
  fetchMock.mockResolvedValue({ ok: true, json: async () => [later] });

  act(() => notifyEntriesChanged());

  await waitFor(() => expect(result.current.recurringRecords).toEqual([later]));
});
