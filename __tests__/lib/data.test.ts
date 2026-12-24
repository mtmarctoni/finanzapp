import {
  getFinanceEntries,
  getEntryById,
  getSummaryStats,
  duplicateEntry,
} from '@/lib/data';
import { type Entry } from '@/lib/definitions';

const baseURL = process.env.NEXTAUTH_URL ?? 'http://localhost:3000';

// Mock fetch globally
global.fetch = jest.fn();

describe('Data fetching functions', () => {
  beforeAll(() => {
    // Mock window.location.origin after jsdom is initialized
    Object.defineProperty(window, 'location', {
      value: {
        origin: baseURL,
      },
      writable: true,
    });
  });

  beforeEach(() => {
    // Clear all mocks before each test
    jest.clearAllMocks();
  });

  describe('getFinanceEntries', () => {
    it('should fetch entries with correct parameters', async () => {
      // Mock successful response
      const mockResponse = {
        data: [
          {
            id: '1',
            fecha: '2023-01-01',
            tipo: 'Ingreso',
            accion: 'Salario',
            que: 'Trabajo',
            plataforma_pago: 'Banco',
            cantidad: 1000,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
            created_at: '2023-01-01T00:00:00.000Z',
            updated_at: '2023-01-01T00:00:00.000Z',
          },
        ],
        totalItems: 1,
        totalPages: 1,
        currentPage: 1,
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      // Call the function with search parameters
      const result = await getFinanceEntries({
        search: 'test',
        from: '2023-01-01',
        to: '2023-01-31',
        page: 2,
      });

      // Check that fetch was called with correct URL
      expect(fetch).toHaveBeenCalledWith(
        `${baseURL}/api/entries?search=test&from=2023-01-01&to=2023-01-31&page=2&itemsPerPage=100`,
      );

      // Check that the function returns the expected result
      expect(result).toEqual(mockResponse);
    });

    it('gives an empty page on an error, and says that it failed', async () => {
      // Mock failed response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      // Call the function
      const result = await getFinanceEntries();

      // Check that it returns an empty result with default values
      expect(result).toEqual({
        data: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        failed: true,
      });
    });
  });

  describe('getFinanceEntries tags', () => {
    it('sends one tag parameter per tag and tagMatch only for any', async () => {
      (fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ data: [] }),
      });

      await getFinanceEntries({ tags: ['A', 'B'], tagMatch: 'any' });
      const anyUrl = new URL((fetch as jest.Mock).mock.calls[0][0] as string);
      expect(anyUrl.searchParams.getAll('tag')).toEqual(['A', 'B']);
      expect(anyUrl.searchParams.get('tagMatch')).toBe('any');

      await getFinanceEntries({ tags: ['A', 'B'], tagMatch: 'all' });
      const allUrl = new URL((fetch as jest.Mock).mock.calls[1][0] as string);
      expect(allUrl.searchParams.getAll('tag')).toEqual(['A', 'B']);
      expect(allUrl.searchParams.has('tagMatch')).toBe(false);
    });
  });

  describe('getEntryById', () => {
    it('should fetch a single entry by ID', async () => {
      // Mock entry data
      const mockEntry: Entry = {
        id: '123',
        fecha: '2023-01-01',
        tipo: 'Ingreso',
        accion: 'Salario',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
        detalle1: null,
        detalle2: null,
        quien: 'Yo',
        tags: [],
        dato_valor: null,
        dato_unidad: null,
        created_at: '2023-01-01T00:00:00.000Z',
        updated_at: '2023-01-01T00:00:00.000Z',
      };

      // Mock successful response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockEntry,
      });

      // Call the function
      const result = await getEntryById('123');

      // Check that fetch was called with correct URL
      expect(fetch).toHaveBeenCalledWith(`${baseURL}/api/entries/123`);

      // Check that the function returns the expected result
      expect(result).toEqual(mockEntry);
    });

    it('should return null when entry is not found', async () => {
      // Mock error response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      // Call the function
      const result = await getEntryById('non-existent');

      // Check that it returns null
      expect(result).toBeNull();
    });
  });

  describe('getSummaryStats', () => {
    it('should fetch summary statistics', async () => {
      // Mock stats data
      const mockStats = {
        totalIncome: 5000,
        incomeCount: 5,
        totalExpense: 3000,
        expenseCount: 10,
        totalInvestment: 2000,
        investmentCount: 2,
        balance: 2000,
      };

      // Mock successful response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockStats,
      });

      // Call the function
      const result = await getSummaryStats();

      // Check that fetch was called with correct URL
      expect(fetch).toHaveBeenCalledWith(`${baseURL}/api/stats`);

      // Check that the function returns the expected result
      expect(result).toEqual(mockStats);
    });

    it('should handle API errors gracefully', async () => {
      // Mock failed response
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      // Call the function
      const result = await getSummaryStats();

      // Check that it returns default values
      expect(result).toEqual({
        totalIncome: 0,
        incomeCount: 0,
        totalExpense: 0,
        totalInvestment: 0,
        investmentCount: 0,
        expenseCount: 0,
        balance: 0,
      });
    });
  });

  describe('duplicateEntry', () => {
    it('should successfully duplicate an entry', async () => {
      const mockDuplicatedEntry: Entry = {
        id: 'duplicated-id',
        fecha: '2023-01-01',
        tipo: 'Ingreso',
        accion: 'Salario',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
        tags: [],
        dato_valor: null,
        dato_unidad: null,
        detalle1: null,
        detalle2: null,
        quien: 'Yo',
        created_at: '2023-01-01T00:00:00.000Z',
        updated_at: '2023-01-01T00:00:00.000Z',
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockDuplicatedEntry,
      });

      const result = await duplicateEntry('original-id');

      expect(fetch).toHaveBeenCalledWith(
        `${baseURL}/api/entries/original-id/duplicate`,
        { method: 'POST' },
      );

      expect(result).toEqual(mockDuplicatedEntry);
    });

    it('should throw an error when duplication fails', async () => {
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      await expect(duplicateEntry('original-id')).rejects.toThrow(
        'API error: 500',
      );
    });
  });
});
