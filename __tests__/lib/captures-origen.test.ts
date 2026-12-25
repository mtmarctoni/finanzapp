import {
  agentOrigen,
  captureOrigen,
  isFromAgent,
  parseOrigen,
  PENDING_ORIGEN_PATTERN,
  REVIEW_REASONS,
  reviewLabel,
  type ReviewReason,
} from '@/lib/captures/origen';

const ALL: ReviewReason[] = REVIEW_REASONS;

describe('captureOrigen', () => {
  it('waits for the owner even with nothing to check', () => {
    expect(captureOrigen([])).toBe('captura_revisar');
  });

  it('stores one letter per reason after the pending prefix', () => {
    expect(captureOrigen(['duplicado', 'moneda'])).toBe('captura_revisar:dm');
  });

  it('fits the VARCHAR(32) column with every reason at once', () => {
    expect(captureOrigen(ALL).length).toBeLessThanOrEqual(32);
  });

  it('has a letter for a new shop and for a doubtful category', () => {
    expect(captureOrigen(['comercio_nuevo', 'categoria'])).toBe(
      'captura_revisar:nt',
    );
  });

  it('gives every reason its own letter', () => {
    const codes = ALL.map((reason) => captureOrigen([reason]));
    expect(new Set(codes).size).toBe(ALL.length);
  });
});

describe('agentOrigen', () => {
  it('is finished with nothing to check, and waits otherwise', () => {
    expect(agentOrigen([])).toBe('agente');
    expect(agentOrigen(['falta_importe', 'pago', 'agente_dudoso'])).toBe(
      'agente_revisar:ipg',
    );
  });

  it('stores a reason that is given twice only once', () => {
    expect(agentOrigen(['pago', 'pago'])).toBe('agente_revisar:p');
  });

  it('fits the VARCHAR(32) column with every reason at once', () => {
    expect(agentOrigen(ALL).length).toBeLessThanOrEqual(32);
  });
});

describe('isFromAgent', () => {
  it.each([
    ['agente', true],
    ['agente_revisar:n', true],
    ['captura', false],
    ['captura_revisar', false],
    ['manual', false],
    ['agentex', false],
    [null, false],
    [undefined, false],
  ])('isFromAgent(%p) is %p', (origen, expected) => {
    expect(isFromAgent(origen)).toBe(expected);
  });
});

describe('parseOrigen', () => {
  it('reads both kinds the same way', () => {
    expect(parseOrigen('agente')).toEqual({ kind: 'reviewed' });
    expect(parseOrigen('agente_revisar:n')).toEqual({
      kind: 'pending',
      reasons: ['comercio_nuevo'],
    });
    expect(parseOrigen(agentOrigen(ALL))).toEqual({
      kind: 'pending',
      reasons: ALL,
    });
  });

  it('reads back every reason it wrote, in order', () => {
    expect(parseOrigen(captureOrigen(ALL))).toEqual({
      kind: 'pending',
      reasons: ALL,
    });
  });

  it('reads a reviewed capture', () => {
    expect(parseOrigen('captura')).toEqual({ kind: 'reviewed' });
  });

  it('reads a pending capture saved before reasons were stored', () => {
    expect(parseOrigen('captura_revisar')).toEqual({
      kind: 'pending',
      reasons: [],
    });
  });

  it('skips a letter it does not know', () => {
    expect(parseOrigen('captura_revisar:dz')).toEqual({
      kind: 'pending',
      reasons: ['duplicado'],
    });
  });

  it.each([
    'manual',
    'receipt',
    '',
    null,
    'captura_revisarx',
    'agente_revisarx',
    'otro_revisar',
  ])('treats %p as neither a capture nor from an agent', (origen) => {
    expect(parseOrigen(origen)).toEqual({ kind: 'other' });
  });
});

describe('PENDING_ORIGEN_PATTERN', () => {
  /** SQL LIKE with backslash escapes, enough to check the pattern. */
  function like(value: string, pattern: string): boolean {
    const source = pattern.replace(/\\(.)|%|_|[.*+?^${}()|[\]]/g, (m, esc) =>
      esc
        ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        : m === '%'
          ? '.*'
          : m === '_'
            ? '.'
            : `\\${m}`,
    );
    return new RegExp(`^${source}$`).test(value);
  }

  it('matches every pending origen and nothing else', () => {
    expect(like('captura_revisar', PENDING_ORIGEN_PATTERN)).toBe(true);
    expect(like(captureOrigen(['fecha']), PENDING_ORIGEN_PATTERN)).toBe(true);
    expect(like('captura', PENDING_ORIGEN_PATTERN)).toBe(false);
    expect(like('capturaXrevisar', PENDING_ORIGEN_PATTERN)).toBe(false);
  });

  it('matches both kinds that wait, and no finished one', () => {
    expect(like('agente_revisar:n', PENDING_ORIGEN_PATTERN)).toBe(true);
    expect(like('captura_revisar', PENDING_ORIGEN_PATTERN)).toBe(true);
    expect(like('agente', PENDING_ORIGEN_PATTERN)).toBe(false);
    expect(like('manual', PENDING_ORIGEN_PATTERN)).toBe(false);
  });
});

describe('reviewLabel', () => {
  const plain = { sinEuros: false, mitad: false };

  it('says whether the euro amount is missing or needs checking', () => {
    expect(reviewLabel('moneda', { ...plain, sinEuros: true })).toBe(
      'Falta el importe en euros',
    );
    expect(reviewLabel('moneda', plain)).toBe('Comprueba el importe en euros');
  });

  it('says whether the half was stored or the account is in doubt', () => {
    expect(reviewLabel('compartido', { ...plain, mitad: true })).toBe(
      'Cuenta compartida: guardada la mitad',
    );
    expect(reviewLabel('compartido', plain)).toBe(
      '¿Cuenta compartida? Guardado entero',
    );
  });

  it('names a new shop and a doubtful category', () => {
    expect(reviewLabel('comercio_nuevo', plain)).toBe('Comercio nuevo');
    expect(reviewLabel('categoria', plain)).toBe('Comprueba la categoría');
  });

  it('names what is in doubt in an entry from an agent', () => {
    expect(reviewLabel('falta_importe', plain)).toBe('Falta el importe');
    expect(reviewLabel('pago', plain)).toBe('Comprueba la forma de pago');
    expect(reviewLabel('agente_dudoso', plain)).toBe(
      'El agente no estaba seguro',
    );
  });

  it('has a label for every reason', () => {
    for (const reason of ALL) expect(reviewLabel(reason, plain)).toBeTruthy();
  });
});
