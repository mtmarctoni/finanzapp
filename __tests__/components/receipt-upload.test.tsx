import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useSession } from 'next-auth/react';

import { downscaleImageFile } from '@/components/ai/imageDownscale';
import { ReceiptUpload } from '@/components/ai/ReceiptUpload';

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }));
jest.mock('@/components/ai/imageDownscale', () => ({
  ...jest.requireActual('@/components/ai/imageDownscale'),
  downscaleImageFile: jest.fn(),
}));

const onParsed = jest.fn<void, [URLSearchParams]>();
const downscaleMock = downscaleImageFile as jest.MockedFunction<
  typeof downscaleImageFile
>;

const RECEIPT = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'r.jpg', {
  type: 'image/jpeg',
});

function mockFetch(payload: unknown, status = 200) {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: status < 400,
    status,
    json: async () => payload,
  });
  global.fetch = fetchMock;
  return fetchMock;
}

function pick(photo = RECEIPT) {
  fireEvent.change(screen.getByLabelText(/recibo/i), {
    target: { files: [photo] },
  });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  (useSession as jest.Mock).mockReturnValue({
    status: 'authenticated',
    data: { user: { id: 'user-1' } },
  });
  downscaleMock.mockResolvedValue(RECEIPT);
});

describe('ReceiptUpload', () => {
  it('stays hidden for an anonymous visitor', () => {
    (useSession as jest.Mock).mockReturnValue({ status: 'unauthenticated' });
    render(<ReceiptUpload onParsed={onParsed} />);
    expect(screen.queryByLabelText(/recibo/i)).not.toBeInTheDocument();
  });

  it('sends the downscaled file and hands over what it read', async () => {
    const fetchMock = mockFetch({
      success: true,
      duplicate: false,
      parsedData: {
        fecha: '2026-09-20',
        tipo: 'Supermercado',
        accion: 'Gasto',
        que: 'Mercadona',
        plataforma_pago: 'Visa',
        cantidad: 43.2,
      },
      receipt: { contentHash: 'abc', confianza: 0.9, comercio: 'Mercadona' },
      providerUsed: 'opencode',
      modelUsed: 'mimo-v2.5-free',
    });

    render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));

    await waitFor(() => expect(onParsed).toHaveBeenCalled());

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/ai/parse-receipt');
    expect((init as RequestInit).method).toBe('POST');
    const body = (init as RequestInit).body as FormData;
    expect(body.get('image')).toBe(RECEIPT);
    expect(downscaleMock).toHaveBeenCalledWith(RECEIPT);

    expect(Object.fromEntries(onParsed.mock.calls[0][0])).toMatchObject({
      rcpt: '1',
      tipo: 'Supermercado',
      content_hash: 'abc',
      comercio: 'Mercadona',
    });
  });

  it('hands over nothing once the person has left', async () => {
    const fetchMock = mockFetch({
      success: true,
      parsedData: { cantidad: 12 },
    });
    const { unmount } = render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
    unmount();

    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onParsed).not.toHaveBeenCalled();
  });

  it.each([
    ['an answer', () => mockFetch({ success: true, parsedData: {} })],
    [
      'an error',
      () => {
        global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
      },
    ],
  ])('drops %s for a photo that was changed meanwhile', async (_, reply) => {
    reply();
    render(<ReceiptUpload onParsed={onParsed} />);
    const button = screen.getByRole('button', { name: /analizar/i });
    pick();
    fireEvent.click(button);
    pick(new File(['other'], 'other.jpg', { type: 'image/jpeg' }));

    await settle();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(onParsed).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    mockFetch({ success: true, parsedData: { cantidad: 12 } });
    fireEvent.click(button);
    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
  });

  // The field then holds a new object, and the browser says nothing about it.
  it.each(['before', 'during'])(
    'hands over a photo that was chosen again %s the reading',
    async (when) => {
      mockFetch({ success: true, parsedData: { cantidad: 12 } });
      render(<ReceiptUpload onParsed={onParsed} />);
      const chooseAgain = () => {
        const photo = new File(['same'], RECEIPT.name, { type: RECEIPT.type });
        Object.defineProperty(screen.getByLabelText(/recibo/i), 'files', {
          value: [photo],
        });
      };
      pick();
      if (when === 'before') chooseAgain();
      fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
      if (when === 'during') chooseAgain();

      await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
    },
  );

  it('marks a low-confidence read for review', async () => {
    mockFetch({
      success: true,
      duplicate: false,
      parsedData: { fecha: '2026-09-20', cantidad: 12 },
      receipt: {
        contentHash: 'abc',
        confianza: 0.4,
        needsReview: true,
        reviewReasons: ['confianza', 'moneda'],
      },
    });
    render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
    await waitFor(() => expect(onParsed).toHaveBeenCalled());
    expect(onParsed.mock.calls[0][0].get('needs_review')).toBe(
      'confianza,moneda',
    );
  });

  it('tells the user the receipt is already saved instead of handing it over', async () => {
    mockFetch({
      success: true,
      duplicate: true,
      duplicateKind: 'exact',
      entry: {
        id: 'e-1',
        que: 'Supermercado',
        comercio: 'Mercadona',
        cantidad: '6.255',
      },
    });
    render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));

    expect(
      await screen.findByText('Ya tienes esta entrada: Mercadona, 6,26 €.'),
    ).toBeInTheDocument();
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('shows the field-level message when the amount cannot be read', async () => {
    mockFetch(
      {
        success: false,
        field: 'cantidad',
        message: 'Haz una foto más cerca del total.',
      },
      422,
    );
    render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
    expect(
      await screen.findByText('Haz una foto más cerca del total.'),
    ).toBeInTheDocument();
  });

  it('explains a 503 without pretending the receipt was saved', async () => {
    mockFetch(
      { success: false, message: 'Prueba con una foto más nítida.' },
      503,
    );
    render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
    expect(
      await screen.findByText('Prueba con una foto más nítida.'),
    ).toBeInTheDocument();
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('does nothing without a file', () => {
    mockFetch({});
    render(<ReceiptUpload onParsed={onParsed} />);
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // The magic-byte guard answers with `error` and no `message`, because the
  // model was never reached. If the component only reads `message`, the user
  // gets the generic string and no idea what to fix.
  it('surfaces the guard error, which arrives without a message', async () => {
    mockFetch(
      {
        success: false,
        error:
          'El archivo no es una imagen válida. Se aceptan JPEG, PNG, WebP, HEIC y HEIF.',
      },
      415,
    );
    render(<ReceiptUpload onParsed={onParsed} />);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /analizar/i }));
    expect(
      await screen.findByText(/no es una imagen válida/i),
    ).toBeInTheDocument();
    expect(onParsed).not.toHaveBeenCalled();
  });
});
