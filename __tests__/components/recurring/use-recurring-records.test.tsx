import { act, renderHook, waitFor } from '@testing-library/react';

import { INITIAL_RECURRING_FORM } from '@/components/recurring/types';
import { useRecurringRecords } from '@/components/recurring/use-recurring-records';
import type { RecurringRecord } from '@/types/finance';

const mockToast = jest.fn();
jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));

const GYM = { id: 'r1', name: 'Gimnasio' } as RecurringRecord;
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
    '¿Eliminar "Gimnasio"? No se puede deshacer.',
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

it.each([
  ['1.234,56', '1.200', { amount: 1234.56, plan_total: 1200 }],
  // Stored numbers that nobody changed, and a plan with no known end.
  [12.345, 1299.5, { amount: 12.345, plan_total: 1299.5 }],
  ['12,5', '', { amount: 12.5, plan_total: 0 }],
])('sends %s and %s as they are read', async (amount, plan_total, sent) => {
  const { result } = renderHook(() => useRecurringRecords());
  await act(async () => {
    await result.current.addRecord({
      ...INITIAL_RECURRING_FORM,
      amount,
      plan_total,
    });
  });

  const [, request] = fetchMock.mock.calls.find(
    ([, options]) => options?.method === 'POST',
  );
  expect(JSON.parse(request.body)).toMatchObject(sent);
});
