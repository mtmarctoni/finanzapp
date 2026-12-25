import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ApiKeyManager } from '@/components/api-key-manager';

const mockToast = jest.fn();

jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));

const ADDRESS = 'http://localhost/api/v1/agent/openapi.json';
const fetchMock = jest.fn();

const agentBox = () =>
  screen.getByRole('checkbox', { name: 'Para un agente: guarda movimientos' });

/** Makes a key through the screen and waits until it is shown. */
async function makeKey(name: string, plaintext: string, forAgent: boolean) {
  fetchMock
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [] }) })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: {
          id: 'key-2',
          name,
          is_active: true,
          created_at: '2026-01-02T10:00:00.000Z',
          updated_at: '2026-01-02T10:00:00.000Z',
          last_used_at: null,
          plaintext,
        },
      }),
    });

  render(<ApiKeyManager />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

  fireEvent.change(screen.getByLabelText('Nombre de la nueva llave'), {
    target: { value: name },
  });
  expect(agentBox()).not.toBeChecked();
  if (forAgent) fireEvent.click(agentBox());
  fireEvent.click(screen.getByRole('button', { name: 'Crear llave' }));
  await screen.findByText(plaintext);
}

describe('ApiKeyManager, keys for agents', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockToast.mockReset();
    global.fetch = fetchMock;
    Object.assign(navigator, {
      clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  it('asks for an agent key only when the box is ticked, and unticks it afterwards', async () => {
    await makeKey('Muse', 'fa_agent_secret', true);

    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      name: 'Muse',
      agente: true,
    });
    expect(agentBox()).not.toBeChecked();
  });

  it('shows and copies the address next to an agent key', async () => {
    await makeKey('Muse', 'fa_agent_secret', true);

    expect(screen.getByText('Dirección para el agente')).toBeInTheDocument();
    expect(screen.getByText(ADDRESS)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar dirección' }));

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(ADDRESS);
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        title: 'Dirección copiada',
        description:
          'Dásela a tu agente. La clave, solo cuando te la pida en privado.',
      }),
    );
  });

  it('shows no address next to any other key', async () => {
    await makeKey('n8n', 'fa_secret', false);

    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      name: 'n8n',
    });
    expect(screen.queryByText(ADDRESS)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Copiar dirección' }),
    ).not.toBeInTheDocument();
  });
});
