import { buildReceiptParseSystemPrompt } from '@/lib/ai/prompts';
import { STANDARD_CATEGORIES } from '@/lib/categories';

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
      'cantidad',
      'moneda',
      'cantidad_eur',
      'fecha',
      'anio_visible',
      'hora',
      'direccion',
      'banco',
      'plataforma_pago',
      'tipo',
      'detalle1',
      'confianza',
    ]) {
      expect(PROMPT).toContain(field);
    }
  });

  it('lists every standard category so the answer is normalizable', () => {
    for (const category of STANDARD_CATEGORIES) {
      expect(PROMPT).toContain(category);
    }
  });

  it('forbids inventing a category outside the list', () => {
    expect(PROMPT).toContain('No inventes categorías');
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
