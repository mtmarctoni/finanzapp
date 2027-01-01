import {
  isShared,
  sameStored,
  storedOf,
  wholeOf,
} from '@/lib/recurring/amount';

const shared = {
  accion: 'Gasto',
  plataforma_pago: 'Joyntlanda',
  detalle1: null,
};
const own = { ...shared, plataforma_pago: 'Banco' };

it('knows the shared account', () => {
  expect(isShared(shared)).toBe(true);
  expect(isShared(own)).toBe(false);
});

it('stores the half of a shared payment, and shows the whole', () => {
  expect(storedOf(12.51, shared)).toBe(6.255);
  expect(wholeOf(6.255, shared)).toBe(12.51);
});

it('leaves any other payment as it is', () => {
  expect(storedOf(12.51, own)).toBe(12.51);
  expect(wholeOf(12.51, own)).toBe(12.51);
});

it('takes a rounded half for the same amount', () => {
  expect(sameStored(6.26, 6.255)).toBe(true);
  expect(sameStored(42.01, 42)).toBe(false);
});
