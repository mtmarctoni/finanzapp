import { act, renderHook } from '@testing-library/react';

const mockDismiss = jest.fn();
const mockToast = jest.fn(() => ({ dismiss: mockDismiss }));

jest.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: mockToast }),
}));

import { useEntriesChanged } from '@/hooks/use-entries-changed';
import { UNDO_WINDOW_MS, usePendingDelete } from '@/hooks/use-pending-delete';

interface ToastCall {
  action: { props: { onClick: () => void; 'data-shortcut'?: string } };
}

function undoFromToast(call = 0) {
  const args = mockToast.mock.calls[call] as unknown as [ToastCall];
  return args[0].action.props.onClick;
}

let commit: jest.Mock;
let onCommitted: jest.Mock;
let onFailed: jest.Mock;

function render() {
  return renderHook(() => usePendingDelete({ commit, onCommitted, onFailed }));
}

beforeEach(() => {
  jest.useFakeTimers();
  mockToast.mockClear();
  mockDismiss.mockClear();
  commit = jest.fn(async () => {});
  onCommitted = jest.fn();
  onFailed = jest.fn();
});

afterEach(async () => {
  // The waiting batch lives outside React; finish it so it cannot leak into
  // the next test.
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
});

describe('usePendingDelete', () => {
  it('hides the ids, shows an undo toast, and commits after the window', async () => {
    const { result } = render();

    act(() => {
      result.current.schedule(['1'], {
        title: 'Registro eliminado',
        description: 'Salario',
      });
    });

    expect(result.current.pendingIds.has('1')).toBe(true);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Registro eliminado',
        description: 'Salario',
        duration: Infinity,
      }),
    );
    expect(commit).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });

    expect(commit).toHaveBeenCalledWith(['1']);
    expect(onCommitted).toHaveBeenCalledWith(['1']);
    expect(mockDismiss).toHaveBeenCalled();
    expect(result.current.pendingIds.size).toBe(0);
  });

  it('marks the undo button for the keyboard', () => {
    const { result } = render();

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });

    const [toast] = mockToast.mock.calls[0] as unknown as [ToastCall];
    expect(toast.action.props['data-shortcut']).toBe('undo');
  });

  it('undo brings the ids back and never commits', async () => {
    const { result } = render();

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    act(() => {
      undoFromToast()();
    });
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    });

    expect(result.current.pendingIds.size).toBe(0);
    expect(commit).not.toHaveBeenCalled();
    expect(onCommitted).not.toHaveBeenCalled();
  });

  it('reports a failed commit and releases the ids', async () => {
    commit.mockRejectedValue(new Error('db down'));
    const { result } = render();

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });

    expect(onFailed).toHaveBeenCalledWith(['1'], expect.any(Error));
    expect(onCommitted).not.toHaveBeenCalled();
    expect(result.current.pendingIds.size).toBe(0);
  });

  it('commits the waiting batch at once when a second delete starts', async () => {
    const { result } = render();

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    await act(async () => {
      result.current.schedule(['2'], { title: 'Registro eliminado' });
    });

    expect(commit).toHaveBeenCalledWith(['1']);
    expect(onCommitted).toHaveBeenCalledWith(['1']);
    expect(result.current.pendingIds.has('1')).toBe(false);
    expect(result.current.pendingIds.has('2')).toBe(true);
    expect(commit).not.toHaveBeenCalledWith(['2']);

    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });

    expect(commit).toHaveBeenCalledWith(['2']);
    expect(commit).toHaveBeenCalledTimes(2);
    expect(result.current.pendingIds.size).toBe(0);
  });

  it('keeps waiting after the page changes and deletes when the window ends', async () => {
    const { result, unmount } = render();
    // The page that is on screen then, such as Mes.
    const reload = jest.fn();
    renderHook(() => useEntriesChanged(reload));

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    unmount();

    expect(commit).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(mockDismiss).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });

    expect(commit).toHaveBeenCalledWith(['1']);
    expect(mockDismiss).toHaveBeenCalled();
    expect(onCommitted).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('can still be undone after the page changes', async () => {
    const { result, unmount } = render();

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    unmount();
    act(() => {
      undoFromToast()();
    });
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    });

    expect(commit).not.toHaveBeenCalled();
  });

  it('reports a failure with its own toast when no page is listening', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    commit.mockRejectedValue(new Error('db down'));
    const { result, unmount } = render();

    act(() => {
      result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    unmount();
    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });

    expect(onFailed).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith({
      title: 'Error al eliminar la entrada',
      variant: 'destructive',
    });
  });

  it('hides the waiting ids again when the page comes back', async () => {
    const first = render();

    act(() => {
      first.result.current.schedule(['1'], { title: 'Registro eliminado' });
    });
    first.unmount();

    const second = render();
    expect(second.result.current.pendingIds.has('1')).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(UNDO_WINDOW_MS);
    });

    expect(onCommitted).toHaveBeenCalledWith(['1']);
    expect(second.result.current.pendingIds.size).toBe(0);
  });
});
