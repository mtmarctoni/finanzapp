import {
  createSafeboxMovement,
  deleteSafeboxMovement,
  getSafebox,
  SafeboxRequestError,
} from '@/lib/safebox-data';
import { NO_BILLS } from '@/lib/safebox/bills';

const fetchMock = jest.fn();
const answer = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue({
    ok: status < 400,
    status,
    json: async () => body,
  });

const originalFetch = global.fetch;
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});
afterEach(() => {
  global.fetch = originalFetch;
});

const save = async () =>
  await createSafeboxMovement({
    id: '0b7f7a52-6a53-4c55-9d3e-2f7f0c1f8a11',
    movementType: 'deposit',
    bills: { ...NO_BILLS, 50: 1 },
    note: null,
  });

it('passes on the words of a refusal', async () => {
  answer(409, { error: 'No hay tanto dinero según lo anotado.' });
  await expect(save()).rejects.toEqual(
    new SafeboxRequestError('No hay tanto dinero según lo anotado.'),
  );
  answer(404, { error: 'Movimiento no encontrado' });
  await expect(deleteSafeboxMovement('1')).rejects.toBeInstanceOf(
    SafeboxRequestError,
  );
});

it.each([
  [400, { error: 'Invalid movement data' }],
  [401, { error: 'Not authenticated' }],
  [500, { error: 'Failed to create safebox movement' }],
  // Not from this app.
  [404, {}],
])(
  'keeps the English words of a %i away from the person',
  async (status, body) => {
    answer(status, body);
    const error: unknown = await save().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SafeboxRequestError);
  },
);

it('gives null when the cash could not be loaded', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  answer(500, { error: 'Failed to load the safebox' });
  await expect(getSafebox()).resolves.toBeNull();
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(getSafebox()).resolves.toBeNull();
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});
