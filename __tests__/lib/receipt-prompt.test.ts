import { buildReceiptParseSystemPrompt } from '@/lib/ai/prompts';
import { STANDARD_CATEGORIES } from '@/lib/categories';
import { buildPairList, MAX_LIST_CHARS, pairLine } from '@/lib/filing/pairs';

const PROMPT = buildReceiptParseSystemPrompt('2026-12-06', '2026-12-05');

describe('buildReceiptParseSystemPrompt', () => {
  it('tells the model the exact date format it must return', () => {
    expect(PROMPT).toContain('YYYY-MM-DD');
  });

  it('grounds "Hoy" and "Ayer" in the dates it is given', () => {
    expect(PROMPT).toContain('"Hoy" es 2026-12-06');
    expect(PROMPT).toContain('"Ayer" es 2026-12-05');
  });

  // The old prompt was a module-level constant, so a long-lived server kept
  // telling the model the day it had started. Two calls with two dates must
  // produce two prompts.
  it('is built per call, not frozen at module load', () => {
    const later = buildReceiptParseSystemPrompt('2027-01-02', '2027-01-01');
    expect(later).toContain('2027-01-02');
    expect(later).not.toContain('2026-12-06');
  });

  it('names every field the schema requires', () => {
    for (const field of [
      'documento',
      'movimiento_destacado',
      'comercio',
      'comercio_corto',
      'clase',
      'cantidad',
      'moneda',
      'cantidad_eur',
      'fecha',
      'anio_visible',
      'hora',
      'direccion',
      'banco',
      'plataforma_pago',
      'detalle1',
      'confianza',
    ]) {
      expect(PROMPT).toContain(field);
    }
  });

  it('lists the standard categories for an owner with no entries', () => {
    const lines = PROMPT.split('\n');
    for (const category of STANDARD_CATEGORIES) {
      expect(lines).toContain(category);
    }
  });

  it('lists the owner pairs, one line each, instead of the standard ones', () => {
    const prompt = buildReceiptParseSystemPrompt('2026-12-06', '2026-12-05', [
      'Comida > Supermercado',
      'Casa/Hogar > Luz > Gas',
    ]);
    const lines = prompt.split('\n');
    expect(lines).toContain('Comida > Supermercado');
    expect(lines).toContain('Casa/Hogar > Luz > Gas');
    expect(lines).not.toContain('Restaurantes');
  });

  // Groq gives 7,000 input tokens a minute, and the prompt is most of what a
  // read costs besides the picture.
  it('stays within 6,200 characters with the longest list', () => {
    const clases = buildPairList(
      Array.from({ length: 200 }, (_, i) => ({
        tipo: `Categoría ${i % 9}`,
        que: `Concepto ${i}`.padEnd(8 + (i % 20), 'x'),
        deImagen: false,
        comercio: null,
        veces: 1,
        orden: i + 1,
      })),
    ).map(pairLine);
    // The list itself is as long as it can get.
    const size = clases.join('\n').length;
    expect(size).toBeGreaterThan(MAX_LIST_CHARS - 40);
    expect(size).toBeLessThanOrEqual(MAX_LIST_CHARS);

    const prompt = buildReceiptParseSystemPrompt(
      '2026-12-06',
      '2026-12-05',
      clases,
    );
    expect(prompt.length + MAX_LIST_CHARS - size).toBeLessThanOrEqual(6200);
  });

  it('forbids converting currencies', () => {
    expect(PROMPT).toContain('NUNCA calcules un cambio de divisa');
  });

  it('tells the model not to pick a movement from an unhighlighted list', () => {
    expect(PROMPT).toContain('no elijas ninguno');
  });

  it('has no unresolved template placeholder', () => {
    expect(PROMPT).not.toContain('${');
  });

  it('asks for a direction, never for the ledger accion', () => {
    expect(PROMPT).not.toContain('accion');
  });

  it('renders the field code spans instead of closing the literal', () => {
    // A raw backtick inside the template literal would truncate the string
    // and break compilation, so every code span must be escaped as \`field\`.
    for (const field of ['cantidad', 'detalle1', 'documento']) {
      expect(PROMPT).toContain(`\`${field}\``);
    }
  });
});
