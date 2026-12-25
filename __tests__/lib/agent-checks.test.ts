import { waitingReasons, type EntryToCheck } from '@/lib/agent/checks';

const TODAY = '2026-12-25';

const FINE: EntryToCheck = {
  importe: 12,
  dia: TODAY,
  filing: [],
  duplicado: false,
  dudoso: false,
};

describe('waitingReasons', () => {
  it.each<[Partial<EntryToCheck>, string[]]>([
    [{}, []],
    [{ importe: 0 }, ['falta_importe']],
    [
      { filing: ['comercio_nuevo', 'categoria', 'pago'] },
      ['comercio_nuevo', 'categoria', 'pago'],
    ],
    [{ filing: ['compartido'] }, ['compartido']],
    [{ duplicado: true }, ['duplicado']],
    [{ dia: '2026-10-26' }, []],
    [{ dia: '2026-10-25' }, ['fecha']],
    [{ importe: 1000 }, []],
    [{ importe: 1000.01 }, ['importe_alto']],
    [{ dudoso: true }, ['agente_dudoso']],
    [
      {
        importe: 0,
        dia: '2026-01-01',
        filing: ['comercio_nuevo', 'compartido'],
        duplicado: true,
        dudoso: true,
      },
      [
        'falta_importe',
        'comercio_nuevo',
        'compartido',
        'duplicado',
        'fecha',
        'agente_dudoso',
      ],
    ],
  ])('%j waits for %j', (change, reasons) => {
    expect(waitingReasons({ ...FINE, ...change }, TODAY)).toEqual(reasons);
  });
});
