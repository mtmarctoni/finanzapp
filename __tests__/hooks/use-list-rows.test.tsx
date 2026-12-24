import { act, renderHook } from '@testing-library/react';

import { useListRows } from '@/hooks/use-list-rows';

type Rows = { names: string[]; failed?: boolean };
const NONE: Rows = { names: [] };

/** A request that waits until the test answers it. */
function slowLoad() {
  const answers: ((rows: Rows) => void)[] = [];
  const load = jest.fn(
    async () =>
      await new Promise<Rows>((resolve) => {
        answers.push(resolve);
      }),
  );
  return {
    load,
    answer: async (at: number, rows: Rows) =>
      await act(async () => answers[at](rows)),
  };
}

function renderList(load: () => Promise<Rows>) {
  const view = renderHook((props) => useListRows(props.load, NONE), {
    initialProps: { load },
  });
  return {
    names: () => view.result.current.rows.names,
    list: () => view.result.current,
    search: (next: () => Promise<Rows>) => view.rerender({ load: next }),
  };
}

it('loads the rows, and loads them again when asked', async () => {
  const { load, answer } = slowLoad();
  const { list, names } = renderList(load);
  expect(list().loaded).toBe(false);
  await answer(0, { names: ['A'] });
  expect(list().loaded).toBe(true);
  expect(names()).toEqual(['A']);

  act(() => list().reload());
  expect(names()).toEqual(['A']);
  await answer(1, { names: ['B', 'A'] });
  expect(names()).toEqual(['B', 'A']);
  expect(load).toHaveBeenCalledTimes(2);
});

it('keeps the old rows until the new ones are there', async () => {
  const first = slowLoad();
  const next = slowLoad();
  const { names, search } = renderList(first.load);
  await first.answer(0, { names: ['A'] });
  search(next.load);
  expect(names()).toEqual(['A']);
  await next.answer(0, { names: ['C'] });
  expect(names()).toEqual(['C']);
});

it('says when the rows on screen are from the search before', async () => {
  const first = slowLoad();
  const next = slowLoad();
  const { list, search } = renderList(first.load);
  await first.answer(0, { names: ['A'] });
  expect(list().areOld).toBe(false);
  act(() => list().reload());
  expect(list().areOld).toBe(false);

  search(next.load);
  expect(list().areOld).toBe(true);
  await next.answer(0, { names: [], failed: true });
  expect(list().areOld).toBe(false);
});

it('drops an answer that comes after a newer request', async () => {
  const first = slowLoad();
  const next = slowLoad();
  const { list, names, search } = renderList(first.load);
  await first.answer(0, { names: ['A'] });
  act(() => list().reload());
  search(next.load);
  await next.answer(0, { names: ['C'] });
  await first.answer(1, { names: ['B', 'A'] });
  expect(names()).toEqual(['C']);
});

it('keeps the rows when the same list does not load again', async () => {
  const { load, answer } = slowLoad();
  const { list, names } = renderList(load);
  await answer(0, { names: ['A'] });
  act(() => list().reload());
  await answer(1, { names: [], failed: true });
  expect(names()).toEqual(['A']);
});

it('does not show the old rows as the result of a search that failed', async () => {
  const first = slowLoad();
  const next = slowLoad();
  const { names, search } = renderList(first.load);
  await first.answer(0, { names: ['A'] });
  search(next.load);
  await next.answer(0, { names: [], failed: true });
  expect(names()).toEqual([]);
});

it('takes a change of the rows on screen', async () => {
  const { load, answer } = slowLoad();
  const { list, names } = renderList(load);
  await answer(0, { names: ['A', 'B'] });
  act(() =>
    list().setRows((rows) => ({
      names: rows.names.filter((name) => name !== 'A'),
    })),
  );
  expect(names()).toEqual(['B']);
});
