import { act, fireEvent, render, screen } from '@testing-library/react';

import { RecordHistory } from '@/components/records/record-history';
import { getEntryHistory } from '@/lib/data';
import type { ChangeVia, EntryHistory } from '@/types/entry-history';

jest.mock('@/lib/data', () => ({ getEntryHistory: jest.fn() }));

const historyMock = jest.mocked(getEntryHistory);

/** Saved once, by this agent. */
const savedBy = (actor_name: string): EntryHistory => ({
  created_at: '2026-12-26T12:05:00.000Z',
  lines: [
    {
      id: '1',
      created_at: '2026-12-26T12:05:00.000Z',
      action: 'created',
      via: 'agent',
      actor_name,
      before: null,
      after: null,
      sent: null,
    },
  ],
});

/** With a way to write that this version does not know. */
const fromNewerVersion: EntryHistory = {
  ...savedBy('Atlas'),
  lines: [{ ...savedBy('Atlas').lines[0], via: 'import' as ChangeVia }],
};

/** A promise that the test answers. */
function held() {
  let answer: (history: EntryHistory) => void = () => {};
  const promise = new Promise<EntryHistory>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

const row = () => screen.getByRole('button');

beforeEach(() => {
  historyMock.mockReset();
});

describe('RecordHistory', () => {
  // A real button, so Enter presses it: `e2e/entry-history.spec.ts`.
  it('is closed at first, and a press opens and closes it', async () => {
    historyMock.mockResolvedValue(savedBy('Atlas'));
    render(<RecordHistory entryId="e-1" />);

    expect(await screen.findByText('Atlas')).toBeInTheDocument();
    expect(historyMock).toHaveBeenCalledWith('e-1');
    expect(row()).toHaveAttribute('aria-expanded', 'false');
    // Safari skips a button without a tabindex.
    expect(row()).toHaveAttribute('tabindex', '0');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    fireEvent.click(row());
    expect(row()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listitem')).toHaveTextContent('Atlas lo guardó');

    fireEvent.click(row());
    expect(row()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('is there before its text', () => {
    historyMock.mockReturnValue(held().promise);
    render(<RecordHistory entryId="e-1" />);
    expect(row()).toHaveTextContent(/^Historial$/);
  });

  it.each([
    ['does not come', async () => await Promise.reject(new Error('down'))],
    ['cannot be read', async () => await Promise.resolve(fromNewerVersion)],
  ])(
    'tries again when the answer %s, instead of opening',
    async (_, answer) => {
      historyMock.mockImplementationOnce(answer);
      historyMock.mockResolvedValueOnce(savedBy('Atlas'));
      render(<RecordHistory entryId="e-1" />);

      expect(await screen.findByText('No se pudo cargar')).toBeInTheDocument();
      fireEvent.click(row());

      expect(await screen.findByText('Atlas')).toBeInTheDocument();
      expect(historyMock).toHaveBeenCalledTimes(2);
      expect(row()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('No se pudo cargar')).not.toBeInTheDocument();
    },
  );

  it('never shows the late answer of the record before', async () => {
    const first = held();
    const second = held();
    historyMock.mockImplementation(
      async (id) => await (id === 'e-1' ? first : second).promise,
    );
    const { rerender } = render(<RecordHistory entryId="e-1" />);
    rerender(<RecordHistory entryId="e-2" />);

    await act(async () => second.answer(savedBy('Nova')));
    expect(row()).toHaveTextContent('Nova');
    await act(async () => first.answer(savedBy('Atlas')));
    expect(row()).toHaveTextContent('Nova');
    expect(row()).not.toHaveTextContent('Atlas');
  });
});
