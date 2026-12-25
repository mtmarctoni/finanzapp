import { act, fireEvent, render, screen, within } from '@testing-library/react';

import CryptoTransactionTable from '@/components/crypto/crypto-transaction-table';
import { takesKeys } from '@/components/shortcuts/targets';
import {
  deleteCryptoTransaction,
  duplicateCryptoTransaction,
  getCryptoTransactions,
} from '@/lib/crypto-data';
import type { CryptoTransaction } from '@/types/finance';

const SIGNED_IN = {
  data: { user: { id: 'test-user' } },
  status: 'authenticated',
};
let mockSession: object = SIGNED_IN;
jest.mock('next-auth/react', () => ({ useSession: () => mockSession }));

const mockGoTo = jest.fn();
jest.mock('@/components/shortcuts/page-change', () => ({
  useGoTo: () => mockGoTo,
  GoLink: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props} data-go-link>
      {children}
    </a>
  ),
}));

jest.mock('@/components/crypto/crypto-form-sheet', () => ({
  openCryptoForm: jest.fn(),
  useCryptoChanged: jest.fn(),
}));

jest.mock('@/lib/crypto-data', () => ({
  getCryptoTransactions: jest.fn(),
  deleteCryptoTransaction: jest.fn(),
  duplicateCryptoTransaction: jest.fn(),
}));

const mockGet = getCryptoTransactions as jest.Mock;
const mockDelete = deleteCryptoTransaction as jest.Mock;
const mockDuplicate = duplicateCryptoTransaction as jest.Mock;

function tx(id: string): CryptoTransaction {
  return {
    id,
    recordId: null,
    transactionType: 'deposit',
    cryptoSymbol: 'BTC',
    amount: 1,
    priceAtTransaction: null,
    toCryptoSymbol: null,
    toAmount: null,
    fromWallet: null,
    toWallet: null,
    fee: 0,
    feeCrypto: null,
    notes: null,
    transactionDate: '2026-01-01',
    externalTxId: null,
    userId: 'test-user',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
}

function page(ids: string[], currentPage = 1) {
  return {
    data: ids.map(tx),
    total: ids.length,
    totalPages: 1,
    currentPage,
  };
}

const rowCheckbox = (id: string) =>
  screen.queryByRole('checkbox', { name: `Seleccionar transacción ${id}` });

function expectActionMarks(container: HTMLElement) {
  for (const [name, mark] of [
    ['Editar', 'edit'],
    ['Duplicar', 'duplicate'],
    ['Eliminar', 'delete'],
  ]) {
    expect(within(container).getByRole('button', { name })).toHaveAttribute(
      'data-shortcut',
      mark,
    );
  }
}

describe('CryptoTransactionTable', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession = SIGNED_IN;
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    jest.spyOn(window, 'alert').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('ignores a slow response for a page the user has left', async () => {
    let resolvePageOne: (value: ReturnType<typeof page>) => void = () =>
      undefined;
    mockGet.mockImplementation(async ({ page: requested }: { page: number }) =>
      requested === 1
        ? await new Promise((resolve) => {
            resolvePageOne = resolve;
          })
        : await Promise.resolve(page(['page-2'], 2)),
    );

    const { rerender } = render(
      <CryptoTransactionTable searchParams={{ page: '1' }} />,
    );
    rerender(<CryptoTransactionTable searchParams={{ page: '2' }} />);

    expect(
      await screen.findByRole('checkbox', {
        name: 'Seleccionar transacción page-2',
      }),
    ).toBeInTheDocument();

    await act(async () => {
      resolvePageOne(page(['page-1'], 1));
    });

    expect(rowCheckbox('page-1')).not.toBeInTheDocument();
    expect(rowCheckbox('page-2')).toBeInTheDocument();
  });

  it('gives no key to the old rows while another page loads', async () => {
    mockGet.mockResolvedValue({ ...page(['page-1']), totalPages: 2 });
    const { rerender } = render(
      <CryptoTransactionTable searchParams={{ page: '1' }} />,
    );
    await screen.findByRole('checkbox', { name: /page-1/ });
    const phoneRow = () => screen.getByRole('listitem');
    expect(takesKeys(rowCheckbox('page-1') as HTMLElement)).toBe(true);
    expect(takesKeys(phoneRow())).toBe(true);

    let answer: (value: unknown) => void = () => undefined;
    mockGet.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    rerender(<CryptoTransactionTable searchParams={{ page: '2' }} />);
    expect(takesKeys(rowCheckbox('page-1') as HTMLElement)).toBe(false);
    expect(takesKeys(phoneRow())).toBe(false);
    expect(
      takesKeys(screen.getByRole('link', { name: 'Página anterior' })),
    ).toBe(true);

    await act(async () => answer({ ...page(['page-2'], 2), totalPages: 2 }));
    expect(takesKeys(rowCheckbox('page-2') as HTMLElement)).toBe(true);
    expect(takesKeys(phoneRow())).toBe(true);
  });

  describe('Duplicar', () => {
    let store: () => void;
    const copyButton = () => screen.getByRole('button', { name: 'Duplicar' });

    beforeEach(() => {
      mockDuplicate.mockReturnValue(
        new Promise<void>((resolve) => {
          store = resolve;
        }),
      );
    });

    it.each([
      ['copies while the app still asks who is signed in', 'loading', 1],
      ['asks to sign in when nobody is signed in', 'unauthenticated', 0],
    ])('%s', async (_name, status, copies) => {
      mockSession = { status };
      mockGet.mockResolvedValue(page(['one']));
      render(<CryptoTransactionTable />);
      await screen.findByRole('checkbox', { name: /one/ });

      fireEvent.click(copyButton());
      expect(mockDuplicate).toHaveBeenCalledTimes(copies);
      expect(window.alert).toHaveBeenCalledTimes(1 - copies);
    });

    it('stores one copy when it is pressed twice', async () => {
      mockGet.mockResolvedValue(page(['one']));
      render(<CryptoTransactionTable />);
      await screen.findByRole('checkbox', { name: /one/ });

      fireEvent.click(copyButton());
      fireEvent.click(copyButton());
      expect(mockDuplicate.mock.calls).toEqual([['one']]);

      mockGet.mockResolvedValue(page(['copy', 'one']));
      await act(async () => store());
      expect(rowCheckbox('copy')).toBeInTheDocument();
      expect(
        screen.getAllByRole('button', { name: 'Duplicar' })[0],
      ).toBeEnabled();
    });

    it('turns off only the buttons of that movement', async () => {
      mockGet.mockResolvedValue(page(['one', 'two']));
      render(<CryptoTransactionTable />);
      const [one, two] = (
        await screen.findAllByRole('checkbox', { name: /transacción/ })
      ).map((box) => within(box.closest('tr') as HTMLElement));

      fireEvent.click(one.getByRole('button', { name: 'Duplicar' }));
      for (const name of ['Duplicar', 'Eliminar']) {
        expect(one.getByRole('button', { name })).toBeDisabled();
        expect(two.getByRole('button', { name })).toBeEnabled();
      }
    });

    it('turns on only the buttons of the movement that is stored', async () => {
      const stores: (() => void)[] = [];
      mockDuplicate.mockImplementation(
        async () =>
          await new Promise<void>((resolve) => {
            stores.push(resolve);
          }),
      );
      mockGet.mockResolvedValue(page(['one', 'two']));
      render(<CryptoTransactionTable />);
      const copies = await screen.findAllByRole('button', { name: 'Duplicar' });
      for (const copy of copies) fireEvent.click(copy);
      for (const copy of copies) expect(copy).toBeDisabled();

      await act(async () => stores[0]());
      expect(copies[0]).toBeEnabled();
      expect(copies[1]).toBeDisabled();
    });

    it('holds back the delete of the selected movements', async () => {
      mockGet.mockResolvedValue(page(['one', 'two']));
      render(<CryptoTransactionTable />);
      fireEvent.click(await screen.findByRole('checkbox', { name: /one/ }));
      const deleteSelected = screen.getByRole('button', {
        name: 'Eliminar transacciones seleccionadas',
      });
      expect(deleteSelected).toBeEnabled();

      fireEvent.click(screen.getAllByRole('button', { name: 'Duplicar' })[0]);
      expect(deleteSelected).toBeDisabled();
      await act(async () => store());
      expect(deleteSelected).toBeEnabled();
    });

    it.each([
      ['closes its own window', 0],
      ['leaves the window of another movement open', 1],
    ])('%s once it is stored', async (_name, opened) => {
      mockGet.mockResolvedValue(page(['one', 'two']));
      render(<CryptoTransactionTable />);
      const phoneRows = await screen.findAllByRole('listitem');
      fireEvent.click(screen.getAllByRole('button', { name: 'Duplicar' })[0]);
      fireEvent.click(within(phoneRows[opened]).getByRole('button'));
      const inWindow = within(screen.getByRole('dialog'));
      for (const name of ['Duplicar', 'Eliminar']) {
        const button = inWindow.getByRole<HTMLButtonElement>('button', {
          name,
        });
        expect(button.disabled).toBe(opened === 0);
      }

      await act(async () => store());
      expect(screen.queryAllByRole('dialog')).toHaveLength(opened);
    });

    it('does not show a movement again that was deleted meanwhile', async () => {
      mockGet.mockResolvedValue(page(['one', 'two']));
      mockDelete.mockResolvedValue(true);
      render(<CryptoTransactionTable />);
      await screen.findByRole('checkbox', { name: /one/ });
      fireEvent.click(screen.getAllByRole('button', { name: 'Duplicar' })[0]);

      let answer: (value: unknown) => void = () => undefined;
      mockGet.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await act(async () => store());
      mockGet.mockResolvedValue(page(['copy', 'one']));
      await act(async () =>
        fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar' })[1]),
      );
      await act(async () => answer(page(['copy', 'one', 'two'])));

      expect(rowCheckbox('copy')).toBeInTheDocument();
      expect(rowCheckbox('two')).not.toBeInTheDocument();
    });

    it('keeps the rows when they cannot load again', async () => {
      mockGet.mockResolvedValue(page(['one']));
      render(<CryptoTransactionTable />);
      await screen.findByRole('checkbox', { name: /one/ });
      fireEvent.click(copyButton());

      mockGet.mockResolvedValue({ ...page([]), failed: true });
      await act(async () => store());
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(rowCheckbox('one')).toBeInTheDocument();
    });

    it('stays on the page asked for meanwhile', async () => {
      mockGet.mockImplementation(
        async ({ page: requested }: { page: number }) =>
          await Promise.resolve(page([`page-${requested}`], requested)),
      );
      const { rerender } = render(
        <CryptoTransactionTable searchParams={{ page: '1' }} />,
      );
      await screen.findByRole('checkbox', { name: /page-1/ });
      fireEvent.click(copyButton());
      rerender(<CryptoTransactionTable searchParams={{ page: '2' }} />);
      await screen.findByRole('checkbox', { name: /page-2/ });

      await act(async () => store());
      expect(rowCheckbox('page-1')).not.toBeInTheDocument();
      expect(rowCheckbox('page-2')).toBeInTheDocument();
    });
  });

  it('marks the page while another page or another order loads', async () => {
    mockGet.mockResolvedValue({ ...page(['one']), totalPages: 2 });
    render(<CryptoTransactionTable searchParams={{ page: '1' }} />);

    expect(
      await screen.findByRole('link', { name: 'Página siguiente' }),
    ).toHaveAttribute('data-go-link');
    fireEvent.click(screen.getByRole('button', { name: 'Fecha' }));
    expect(mockGoTo.mock.calls).toEqual([
      ['/investment/crypto?page=1&sortBy=transaction_date&sortOrder=asc'],
    ]);
  });

  it('keeps rows whose delete failed and reports them', async () => {
    let stored = ['ok', 'broken'];
    mockGet.mockImplementation(async () => page(stored));
    mockDelete.mockImplementation(async (id: string) => {
      if (id === 'ok') stored = ['broken'];
      return id === 'ok';
    });

    render(<CryptoTransactionTable />);

    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: 'Seleccionar todas las filas',
      }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Eliminar transacciones seleccionadas',
        }),
      );
    });

    expect(mockDelete).toHaveBeenCalledTimes(2);
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(rowCheckbox('ok')).not.toBeInTheDocument();
    expect(rowCheckbox('broken')).toBeInTheDocument();
    expect(window.alert).toHaveBeenCalledWith(
      'No se pudo eliminar 1 transacción',
    );
  });

  it('keeps the way back when the last page loses its last row', async () => {
    mockGet.mockResolvedValue({
      ...page(['last'], 2),
      total: 101,
      totalPages: 2,
    });
    mockDelete.mockResolvedValue(true);
    render(<CryptoTransactionTable searchParams={{ page: '2' }} />);
    await screen.findByRole('checkbox', { name: /last/ });

    mockGet.mockResolvedValue({ ...page([], 2), total: 100 });
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' })),
    );

    expect(mockGet).toHaveBeenCalledTimes(2);
    const pages = screen.getByRole('navigation', { name: 'Paginación' });
    expect(
      within(pages).getByRole('link', { name: 'Página anterior' }),
    ).toHaveAttribute('href', '/investment/crypto?page=1');
    expect(pages).toHaveTextContent(/^0 de 100.*2 \/ 2/);
  });

  it('reports a failed single delete', async () => {
    mockGet.mockResolvedValue(page(['broken']));
    mockDelete.mockResolvedValue(false);

    render(<CryptoTransactionTable />);

    await screen.findByRole('checkbox', {
      name: 'Seleccionar transacción broken',
    });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar' })[0]);
    });

    expect(rowCheckbox('broken')).toBeInTheDocument();
    expect(window.alert).toHaveBeenCalledWith(
      'Error al eliminar la transacción',
    );
  });

  it('marks the rows of the table and those of the phone list', async () => {
    mockGet.mockResolvedValue(page(['one', 'two']));
    const { container } = render(<CryptoTransactionTable />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar transacción one',
    });

    for (const rows of ['tbody tr', 'li']) {
      expect(
        container.querySelectorAll(`${rows}[data-shortcut-row]`).length,
      ).toBe(2);
    }
  });

  it('names the movement in the delete question', async () => {
    mockGet.mockResolvedValue(page(['one']));
    (window.confirm as jest.Mock).mockReturnValue(false);
    render(<CryptoTransactionTable />);
    const row = (
      await screen.findByRole('checkbox', {
        name: 'Seleccionar transacción one',
      })
    ).closest('tr') as HTMLElement;
    const date = within(row).getAllByRole('cell')[1].textContent;

    fireEvent.click(within(row).getByRole('button', { name: 'Eliminar' }));

    expect(date).toContain('ene');
    expect(window.confirm).toHaveBeenCalledWith(
      `¿Eliminar la transacción de BTC del ${date}? No se puede deshacer.`,
    );
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('marks the actions of the row and of the open movement', async () => {
    mockGet.mockResolvedValue(page(['one']));
    const { container } = render(<CryptoTransactionTable />);
    const row = (
      await screen.findByRole('checkbox', {
        name: 'Seleccionar transacción one',
      })
    ).closest('tr') as HTMLElement;
    const phoneRow = container.querySelector('ul button') as HTMLElement;

    expectActionMarks(row);
    expect(container.querySelector('ul [data-shortcut]')).toBeNull();

    fireEvent.click(phoneRow);
    expectActionMarks(screen.getByRole('dialog'));
  });

  it.each([
    { current: '1', link: 'Página siguiente', mark: 'page-next' },
    { current: '2', link: 'Página anterior', mark: 'page-prev' },
  ])(
    'marks only the page link that works on page $current',
    async ({ current, link, mark }) => {
      mockGet.mockResolvedValue({
        ...page(['one'], Number(current)),
        totalPages: 2,
      });
      const { container } = render(
        <CryptoTransactionTable searchParams={{ page: current }} />,
      );

      expect(await screen.findByRole('link', { name: link })).toHaveAttribute(
        'data-shortcut',
        mark,
      );
      expect(
        container.querySelectorAll('[data-shortcut^="page-"]').length,
      ).toBe(1);
    },
  );
});
