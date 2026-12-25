import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { RecordForm } from '@/components/recurring/record-form';
import { INITIAL_RECURRING_FORM } from '@/components/recurring/types';

jest.mock('@/components/ui/combobox', () => ({
  Combobox: ({
    options,
    value,
    onChange,
    placeholder,
    loading,
    ref,
  }: {
    options: string[];
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    loading?: boolean;
    ref?: React.Ref<HTMLButtonElement>;
  }) => (
    <div>
      <button ref={ref} type="button" onClick={() => onChange('Salario')}>
        {value || placeholder}
      </button>
      <span data-testid="combobox-loading">{String(Boolean(loading))}</span>
      <ul data-testid="combobox-options">
        {options.map((option) => (
          <li key={option}>{option}</li>
        ))}
      </ul>
    </div>
  ),
}));

const mockFetch = jest.fn();

beforeAll(() => {
  global.fetch = mockFetch;
});

const props = {
  formData: INITIAL_RECURRING_FORM,
  loading: false,
  isEditing: false,
  onChange: jest.fn(),
  onCancel: jest.fn(),
  onSubmit: jest.fn(),
};

function setOptions(tipo: string[]) {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ tipo, que: [], plataforma_pago: [], quien: [] }),
  });
}

async function renderForm() {
  render(<RecordForm {...props} />);
  // Wait for the options request to settle so the list is populated.
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  await waitFor(() =>
    expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
  );
}

function optionList() {
  return screen.getByTestId('combobox-options');
}

describe('RecordForm categoría dropdown', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('offers the categories returned by the API, not a hardcoded list', async () => {
    // 'Salario' and 'Vivienda' were never in the old hardcoded CATEGORIES array,
    // so rendering them proves the list is now sourced from the database.
    setOptions(['Salario', 'Vivienda', 'Ocio']);

    await renderForm();

    const options = within(optionList()).getAllByRole('listitem');
    expect(options.map((o) => o.textContent)).toEqual([
      'Salario',
      'Vivienda',
      'Ocio',
    ]);
  });

  it('requests the shared options endpoint that both forms read', async () => {
    setOptions(['Ocio']);

    await renderForm();

    expect(mockFetch).toHaveBeenCalledWith('/api/options');
  });

  it('does not hardcode the legacy category list', async () => {
    setOptions(['Ocio']);

    await renderForm();

    // These came from the deleted types/categories.ts. If any reappear without
    // coming from the API, the hardcoded source has been reintroduced.
    expect(within(optionList()).queryByText('QFI')).not.toBeInTheDocument();
    expect(
      within(optionList()).queryByText('Cripto W'),
    ).not.toBeInTheDocument();
  });

  it('shows a loading state until options arrive', async () => {
    let resolveFetch: (value: unknown) => void = () => {};
    mockFetch.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );

    render(<RecordForm {...props} />);

    expect(screen.getByTestId('combobox-loading')).toHaveTextContent('true');

    resolveFetch({
      ok: true,
      json: async () => ({ tipo: ['Ocio'] }),
    });

    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );
  });

  it('still renders the form when the options request fails', async () => {
    mockFetch.mockRejectedValue(new Error('network down'));

    render(<RecordForm {...props} />);

    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );
    expect(screen.getByText('Crear registro recurrente')).toBeInTheDocument();
    expect(within(optionList()).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('tolerates a response missing the tipo key', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });

    await renderForm();

    expect(within(optionList()).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('reports a newly chosen category to the parent', async () => {
    setOptions(['Salario']);
    const onChange = jest.fn();

    render(<RecordForm {...props} onChange={onChange} />);
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );

    fireEvent.click(screen.getByRole('button', { name: /seleccionar/i }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: 'Salario' }),
    );
  });
});

describe('RecordForm entry fields', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ tipo: [], tags: ['Viaje Japón'] }),
    });
  });

  it('labels the detail fields Nota and Comercio', async () => {
    render(
      <RecordForm
        {...props}
        formData={{ ...INITIAL_RECURRING_FORM, detalle1: 'n', detalle2: 'c' }}
      />,
    );
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());

    expect(screen.getByLabelText('Nota')).toHaveValue('n');
    expect(screen.getByLabelText('Comercio')).toHaveValue('c');
    expect(screen.queryByText('Detalle')).not.toBeInTheDocument();
  });

  it('adds a tag with the spelling the user already has', async () => {
    const onChange = jest.fn();
    render(<RecordForm {...props} onChange={onChange} />);
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );

    const tagsInput = screen.getByLabelText('Etiquetas');
    fireEvent.change(tagsInput, { target: { value: 'viaje japon' } });
    fireEvent.keyDown(tagsInput, { key: 'Enter' });

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ tags: ['Viaje Japón'] }),
    );
  });

  it('shows the plan total only while counting payments', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<RecordForm {...props} onChange={onChange} />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());

    expect(screen.queryByLabelText(/Total del plan/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: /Contar pagos/ }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ cuenta_pagos: true }),
    );

    rerender(
      <RecordForm
        {...props}
        onChange={onChange}
        formData={{ ...INITIAL_RECURRING_FORM, cuenta_pagos: true }}
      />,
    );
    const total = screen.getByLabelText(/Total del plan/);
    fireEvent.change(total, { target: { value: '1299' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ cuenta_pagos: true, plan_total: '1299' }),
    );
  });
});

describe('RecordForm with a missing field', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setOptions([]);
  });

  async function save(filled: Partial<typeof INITIAL_RECURRING_FORM>) {
    const onSubmit = jest.fn();
    render(
      <RecordForm
        {...props}
        formData={{ ...INITIAL_RECURRING_FORM, ...filled }}
        onSubmit={onSubmit}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );
    const button = screen.getByRole('button', { name: 'Añadir registro' });
    button.focus();
    fireEvent.click(button);
    // The page shows the message, so it must hear about the save.
    expect(onSubmit).toHaveBeenCalledTimes(1);
    return button;
  }

  it('moves the cursor to an empty Nombre first', async () => {
    await save({});
    expect(screen.getByLabelText('Nombre')).toHaveFocus();
  });

  it('moves the cursor to an empty Importe when Nombre is filled', async () => {
    await save({ name: 'Alquiler' });
    expect(screen.getByLabelText('Importe')).toHaveFocus();
  });

  it('moves the cursor to Categoría when only that is empty', async () => {
    await save({ name: 'Alquiler', amount: '700' });
    expect(
      screen.getByRole('button', { name: 'Seleccionar categoría' }),
    ).toHaveFocus();
  });

  it('leaves the cursor alone when nothing is missing', async () => {
    const button = await save({
      name: 'Alquiler',
      amount: '700',
      tipo: 'Vivienda',
    });
    expect(button).toHaveFocus();
  });
});

describe('RecordForm type', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setOptions([]);
  });

  const stops = () =>
    screen.getAllByRole('radio').map((radio) => radio.tabIndex);

  it('moves to the next type with an arrow', async () => {
    const onChange = jest.fn();
    render(<RecordForm {...props} onChange={onChange} />);
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );

    const gasto = screen.getByRole('radio', { name: 'Gasto' });
    gasto.focus();
    fireEvent.keyDown(gasto, { key: 'ArrowRight' });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      ...INITIAL_RECURRING_FORM,
      accion: 'Ingreso',
    });
    expect(screen.getByRole('radio', { name: 'Ingreso' })).toHaveFocus();
  });

  it('is one Tab stop: the chosen type, or the first one', async () => {
    const { rerender } = render(
      <RecordForm
        {...props}
        formData={{ ...INITIAL_RECURRING_FORM, accion: 'Inversión' }}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );
    expect(stops()).toEqual([-1, -1, 0]);

    rerender(
      <RecordForm
        {...props}
        formData={{ ...INITIAL_RECURRING_FORM, accion: '' }}
      />,
    );
    expect(stops()).toEqual([0, -1, -1]);
  });
});

describe('RecordForm switches', () => {
  it('are reached with Tab in Safari', async () => {
    setOptions([]);
    render(<RecordForm {...props} />);
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );
    for (const name of [/Contar pagos/, /Activo/]) {
      expect(screen.getByRole('switch', { name })).toHaveAttribute(
        'tabindex',
        '0',
      );
    }
  });
});

describe('RecordForm save button', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setOptions([]);
  });

  it('shows its keys, but not while it saves', async () => {
    const { rerender } = render(<RecordForm {...props} />);
    await waitFor(() =>
      expect(screen.getByTestId('combobox-loading')).toHaveTextContent('false'),
    );
    const button = screen.getByRole('button', { name: 'Añadir registro' });
    expect(button.querySelector('kbd')).toBeInTheDocument();

    rerender(<RecordForm {...props} loading />);
    expect(button.querySelector('kbd')).not.toBeInTheDocument();
  });
});
