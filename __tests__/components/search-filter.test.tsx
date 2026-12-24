import { render, screen, fireEvent, within } from '@testing-library/react';
import { useSearchParams, usePathname } from 'next/navigation';

import { SearchFilter } from '@/components/search-filter';

// Mock Next.js modules
jest.mock('next/navigation', () => ({
  useSearchParams: jest.fn(),
  usePathname: jest.fn(),
}));

const mockGoTo = jest.fn();
jest.mock('@/components/shortcuts/page-change', () => ({
  useGoTo: () => mockGoTo,
}));

const PLACEHOLDER = 'Buscar por texto o etiqueta...';

describe('SearchFilter', () => {
  const withParams = (values: Record<string, string>) => {
    const params = new URLSearchParams(values);
    (useSearchParams as jest.Mock).mockReturnValue(params);
  };

  /** The URL the component last navigated to, as URLSearchParams. */
  const lastPushed = () => {
    const url = mockGoTo.mock.calls.at(-1)?.[0] as string;
    const [path, query = ''] = url.split('?');
    return { path, params: new URLSearchParams(query) };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (usePathname as jest.Mock).mockReturnValue('/records');
    withParams({});
  });

  it('renders the search field and the filter chips', () => {
    render(<SearchFilter />);

    expect(screen.getByPlaceholderText(PLACEHOLDER)).toBeInTheDocument();
    for (const name of [
      'Todos',
      'Gastos',
      'Ingresos',
      'Inversiones',
      'Este mes',
      '3 meses',
      '6 meses',
      '1 año',
      'Fechas',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Nothing to clear yet
    expect(
      screen.queryByRole('button', { name: 'Limpiar' }),
    ).not.toBeInTheDocument();
  });

  it('marks only the search field for the keyboard', () => {
    render(<SearchFilter />);

    expect(screen.getByPlaceholderText(PLACEHOLDER)).toHaveAttribute(
      'data-shortcut',
      'search',
    );
    expect(document.querySelectorAll('[data-shortcut]')).toHaveLength(1);
  });

  it('initializes with search params values', () => {
    withParams({ search: 'test search', accion: 'Ingreso' });

    render(<SearchFilter />);

    expect(
      screen.getByPlaceholderText<HTMLInputElement>(PLACEHOLDER).value,
    ).toBe('test search');
    expect(screen.getByRole('button', { name: 'Ingresos' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('applies the search on submit and resets pagination', () => {
    withParams({ page: '3' });
    render(<SearchFilter />);

    fireEvent.change(screen.getByPlaceholderText(PLACEHOLDER), {
      target: { value: 'test query' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }));

    const { path, params } = lastPushed();
    expect(path).toBe('/records');
    expect(params.get('search')).toBe('test query');
    expect(params.get('page')).toBe('1');
  });

  it('applies the type filter as soon as a chip is tapped', () => {
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Gastos' }));
    expect(lastPushed().params.get('accion')).toBe('Gasto');

    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    expect(lastPushed().params.has('accion')).toBe(false);
  });

  it('sets from/to for a period preset', () => {
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Este mes' }));

    const { params } = lastPushed();
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    expect(params.get('from')).toBe(`${now.getFullYear()}-${month}-01`);
    expect(params.get('to')).toMatch(
      new RegExp(`^${now.getFullYear()}-${month}-\\d{2}$`),
    );
    expect(screen.getByRole('button', { name: 'Este mes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('applies a custom date range from the dates sheet', () => {
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Fechas' }));
    fireEvent.change(screen.getByLabelText('Desde'), {
      target: { value: '2023-01-01' },
    });
    fireEvent.change(screen.getByLabelText('Hasta'), {
      target: { value: '2023-01-31' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));

    const { params } = lastPushed();
    expect(params.get('from')).toBe('2023-01-01');
    expect(params.get('to')).toBe('2023-01-31');
    expect(params.get('page')).toBe('1');
  });

  it('resets every filter when Limpiar is clicked', () => {
    withParams({
      search: 'test search',
      accion: 'Ingreso',
      from: '2023-01-01',
      to: '2023-01-31',
    });
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));

    expect(mockGoTo).toHaveBeenLastCalledWith('/records?page=1');
    expect(
      screen.getByPlaceholderText<HTMLInputElement>(PLACEHOLDER).value,
    ).toBe('');
  });
});

describe('SearchFilter tag filter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (usePathname as jest.Mock).mockReturnValue('/records');
  });

  const withUrl = (url: string) =>
    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams(url));
  const pushed = () => {
    const url = mockGoTo.mock.calls.at(-1)?.[0] as string;
    return new URLSearchParams(url.split('?')[1]);
  };
  const openSheet = () => {
    fireEvent.click(screen.getByRole('button', { name: /^Etiquetas/ }));
    return screen.getByRole('dialog', { name: 'Etiquetas' });
  };

  it('opens the sheet and applies the ticked tags', () => {
    withUrl('');
    render(<SearchFilter tagOptions={['Viaje', 'Japón', 'Regalos']} />);

    const dialog = openSheet();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Viaje' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Japón' }));
    expect(mockGoTo).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aplicar' }));

    expect(mockGoTo).toHaveBeenLastCalledWith(
      '/records?tag=Viaje&tag=Jap%C3%B3n&page=1',
    );
  });

  it('narrows the list ignoring accents', () => {
    withUrl('');
    render(<SearchFilter tagOptions={['Viaje', 'Japón', 'Regalos']} />);

    const dialog = openSheet();
    fireEvent.change(within(dialog).getByLabelText('Filtrar etiquetas'), {
      target: { value: 'japon' },
    });

    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    expect(
      within(dialog).getByRole('checkbox', { name: 'Japón' }),
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Filtrar etiquetas'), {
      target: { value: 'zzz' },
    });
    expect(
      within(dialog).getByText('Ninguna etiqueta coincide.'),
    ).toBeInTheDocument();
  });

  it('says so when there are no tags', () => {
    withUrl('');
    render(<SearchFilter tagOptions={[]} />);

    const dialog = openSheet();
    expect(
      within(dialog).getByText('Aún no has usado etiquetas.'),
    ).toBeInTheDocument();
  });

  it('shows a chip per selected tag and removes only that one', () => {
    withUrl('tag=Viaje&tag=Japón&page=3');
    render(<SearchFilter tagOptions={['Viaje', 'Japón']} />);

    expect(
      screen.getByRole('button', { name: 'Etiquetas (2)' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Quitar etiqueta Viaje' }),
    );

    expect(pushed().getAll('tag')).toEqual(['Japón']);
    expect(pushed().get('page')).toBe('1');
  });

  it('shows a single tag tapped on a record as one chip', () => {
    withUrl('tag=GSX');
    render(<SearchFilter />);

    expect(
      screen.getByRole('button', { name: 'Etiquetas (1)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Quitar etiqueta GSX' }),
    ).toBeInTheDocument();
  });

  it('shows the switch only with two or more tags', () => {
    withUrl('tag=A');
    const { unmount } = render(<SearchFilter />);
    expect(
      screen.queryByRole('radiogroup', { name: 'Coincidir etiquetas' }),
    ).not.toBeInTheDocument();
    unmount();

    withUrl('tag=A&tag=B');
    render(<SearchFilter />);
    const group = screen.getByRole('radiogroup', {
      name: 'Coincidir etiquetas',
    });
    expect(within(group).getByRole('radio', { name: 'Todas' })).toBeChecked();
  });

  it('sets tagMatch=any with Cualquiera and drops it for Todas', () => {
    withUrl('tag=A&tag=B');
    const { unmount } = render(<SearchFilter />);
    fireEvent.click(screen.getByRole('radio', { name: 'Cualquiera' }));
    expect(pushed().get('tagMatch')).toBe('any');
    expect(pushed().getAll('tag')).toEqual(['A', 'B']);
    expect(pushed().get('page')).toBe('1');
    unmount();

    withUrl('tag=A&tag=B&tagMatch=any');
    render(<SearchFilter />);
    expect(screen.getByRole('radio', { name: 'Cualquiera' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Todas' }));
    expect(pushed().has('tagMatch')).toBe(false);
  });

  it('drops tagMatch when only one tag remains', () => {
    withUrl('tag=A&tag=B&tagMatch=any');
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Quitar etiqueta A' }));

    expect(pushed().getAll('tag')).toEqual(['B']);
    expect(pushed().has('tagMatch')).toBe(false);
  });

  it('Limpiar removes every tag and the switch', () => {
    withUrl('tag=A&tag=B&tagMatch=any&search=gas');
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));

    expect(mockGoTo).toHaveBeenLastCalledWith('/records?page=1');
  });

  it('keeps the tags when another filter changes', () => {
    withUrl('tag=Viaje+%26+co&tag=B&tagMatch=any');
    render(<SearchFilter />);

    fireEvent.click(screen.getByRole('button', { name: 'Gastos' }));

    expect(pushed().getAll('tag')).toEqual(['Viaje & co', 'B']);
    expect(pushed().get('tagMatch')).toBe('any');
  });

  it('searches with the new placeholder', () => {
    withUrl('');
    render(<SearchFilter />);

    fireEvent.change(screen.getByPlaceholderText(PLACEHOLDER), {
      target: { value: 'viaje' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(pushed().get('search')).toBe('viaje');
  });

  it('picks up a new URL, such as a tag tapped in the detail sheet', () => {
    const search = useSearchParams as jest.Mock;
    search.mockReturnValue(new URLSearchParams({ search: 'gas' }));
    const { rerender } = render(<SearchFilter />);

    search.mockReturnValue(new URLSearchParams({ tag: 'GSX' }));
    rerender(<SearchFilter />);

    expect(
      screen.getByPlaceholderText<HTMLInputElement>(PLACEHOLDER).value,
    ).toBe('');
    expect(
      screen.getByRole('button', { name: 'Quitar etiqueta GSX' }),
    ).toBeInTheDocument();
  });

  describe('a search typed but not yet submitted', () => {
    const search = () => useSearchParams as jest.Mock;
    const box = () =>
      screen.getByPlaceholderText<HTMLInputElement>(PLACEHOLDER);

    function typeDraft(url: Record<string, string>) {
      search().mockReturnValue(new URLSearchParams(url));
      const view = render(<SearchFilter />);
      fireEvent.change(box(), { target: { value: 'mercadona' } });
      return view;
    }

    it.each([
      ['the page', { tag: 'GSX', page: '2' }],
      ['the sort', { tag: 'GSX', sortBy: 'cantidad', sortOrder: 'desc' }],
    ])('stays when %s changes', (_label, next) => {
      const { rerender } = typeDraft({ tag: 'GSX', page: '1' });

      search().mockReturnValue(new URLSearchParams(next));
      rerender(<SearchFilter />);

      expect(box().value).toBe('mercadona');
    });

    it('gives way to a new tag in the URL', () => {
      const { rerender } = typeDraft({ page: '1' });

      search().mockReturnValue(new URLSearchParams({ tag: 'GSX' }));
      rerender(<SearchFilter />);

      expect(box().value).toBe('');
    });

    it('gives way to a new search in the URL', () => {
      const { rerender } = typeDraft({ page: '1' });

      search().mockReturnValue(new URLSearchParams({ search: 'luz' }));
      rerender(<SearchFilter />);

      expect(box().value).toBe('luz');
    });
  });
});
