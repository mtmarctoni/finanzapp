import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { trackInputMode } from '@/components/shortcuts/reached-with-keys';
import {
  moveRow,
  pressRowAction,
  rememberPlace,
} from '@/components/shortcuts/rows';

const onDelete = jest.fn();

/** A row as the lists have it: a tick box, a button that opens it, Eliminar. */
function Row({ name, busy }: { name: string; busy?: boolean }) {
  return (
    <li data-shortcut-row aria-busy={busy}>
      <button
        type="button"
        role="checkbox"
        aria-checked={false}
        aria-label={`Seleccionar ${name}`}
      />
      <button type="button">{name}</button>
      <button
        type="button"
        data-shortcut="delete"
        onClick={() => onDelete(name)}
      >
        Eliminar {name}
      </button>
    </li>
  );
}

function List({ names, busy = [] }: { names: string[]; busy?: string[] }) {
  return (
    <ul>
      {names.map((name) => (
        <Row key={name} name={name} busy={busy.includes(name)} />
      ))}
    </ul>
  );
}

const button = (name: string) => screen.getByRole('button', { name });

function click(el: HTMLElement) {
  fireEvent.pointerDown(el);
  el.focus();
}

/** What the key listener does around each key: note the place, then move. */
function key(name: 'ArrowDown' | 'ArrowUp') {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: name });
  rememberPlace();
  return moveRow(name === 'ArrowDown' ? 1 : -1);
}

let stop: () => void;
let address = 0;

beforeEach(() => {
  Element.prototype.scrollIntoView = jest.fn();
  onDelete.mockReset();
  // The place belongs to an address: a new one for each test.
  address += 1;
  window.history.pushState(null, '', `/lista-${address}`);
  stop = trackInputMode();
});

afterEach(() => stop());

describe('moveRow', () => {
  it('starts at the first row and moves one by one', () => {
    render(<List names={['A', 'B', 'C']} />);
    expect(key('ArrowDown')).toBe(true);
    expect(button('A')).toHaveFocus();
    key('ArrowDown');
    expect(button('B')).toHaveFocus();
    key('ArrowUp');
    expect(button('A')).toHaveFocus();
  });

  it('brings the row into view without moving the page first', () => {
    render(<List names={['A', 'B']} />);
    const focus = jest.spyOn(button('A'), 'focus');
    key('ArrowDown');
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    const row = button('A').closest('li');
    expect(jest.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual(
      [row],
    );
  });

  it('does nothing on ↑ before a row was marked', () => {
    render(<List names={['A', 'B']} />);
    expect(key('ArrowUp')).toBe(false);
    expect(document.body).toHaveFocus();
  });

  it('says no at the end of the list, and stays', () => {
    render(<List names={['A']} />);
    key('ArrowDown');
    expect(key('ArrowDown')).toBe(false);
    expect(button('A')).toHaveFocus();
    expect(key('ArrowUp')).toBe(false);
  });

  it('says no when there are no rows', () => {
    render(<List names={[]} />);
    expect(key('ArrowDown')).toBe(false);
  });

  it('goes to the row that took the place of a deleted one', () => {
    const { rerender } = render(<List names={['A', 'B', 'C']} />);
    key('ArrowDown');
    key('ArrowDown');
    rerender(<List names={['A', 'C']} />);
    expect(document.body).toHaveFocus();
    key('ArrowDown');
    expect(button('C')).toHaveFocus();
  });

  it('goes to the row above that place with ↑', () => {
    const { rerender } = render(<List names={['A', 'B', 'C']} />);
    key('ArrowDown');
    key('ArrowDown');
    rerender(<List names={['A', 'C']} />);
    key('ArrowUp');
    expect(button('A')).toHaveFocus();
  });

  it('goes to the last row when the last one was deleted', () => {
    const { rerender } = render(<List names={['A', 'B']} />);
    key('ArrowDown');
    key('ArrowDown');
    rerender(<List names={['A']} />);
    key('ArrowDown');
    expect(button('A')).toHaveFocus();
  });

  it('starts at the top on another address', () => {
    render(<List names={['A', 'B', 'C']} />);
    key('ArrowDown');
    key('ArrowDown');
    button('B').blur();
    window.history.pushState(null, '', '?page=2');
    key('ArrowDown');
    expect(button('A')).toHaveFocus();
  });

  it('comes back to the same row after a visit to another address', () => {
    const { rerender } = render(<List names={['A', 'B', 'C']} />);
    const list = window.location.href;
    key('ArrowDown');
    key('ArrowDown');
    window.history.pushState(null, '', '/edit/b');
    rerender(<input aria-label="Cantidad" />);
    rememberPlace();
    window.history.pushState(null, '', list);
    rerender(<List names={['A', 'B', 'C']} />);
    key('ArrowDown');
    expect(button('B')).toHaveFocus();
  });

  it('goes on from a row that was clicked', () => {
    render(<List names={['A', 'B', 'C']} />);
    click(screen.getByRole('checkbox', { name: 'Seleccionar B' }));
    key('ArrowDown');
    expect(button('C')).toHaveFocus();
    click(button('B'));
    key('ArrowUp');
    expect(button('A')).toHaveFocus();
  });

  it('goes to the first row when asked, not to the remembered one', () => {
    render(<List names={['A', 'B', 'C']} />);
    key('ArrowDown');
    key('ArrowDown');
    button('B').blur();
    expect(moveRow(1, true)).toBe(true);
    expect(button('A')).toHaveFocus();
  });

  it('skips a row that is being saved', () => {
    const { rerender } = render(<List names={['A', 'B', 'C']} />);
    key('ArrowDown');
    rerender(<List names={['A', 'B', 'C']} busy={['A']} />);
    // The button that confirmed it is off now, so a browser drops the focus.
    button('A').blur();
    key('ArrowDown');
    expect(button('B')).toHaveFocus();
  });

  it('stays off the old rows until the new ones are there', () => {
    const rows = (busy: boolean, names: string[]) => (
      <div aria-busy={busy}>
        <List names={names} />
      </div>
    );
    const { rerender } = render(rows(false, ['A', 'B', 'C']));
    key('ArrowDown');
    key('ArrowDown');
    // A search: the address is new, the rows are still the old ones.
    window.history.pushState(null, '', '?search=c');
    rerender(rows(true, ['A', 'B', 'C']));
    expect(key('ArrowDown')).toBe(false);
    expect(button('B')).toHaveFocus();
    expect(pressRowAction('delete')).toBe(false);

    rerender(rows(false, ['C', 'D']));
    key('ArrowDown');
    expect(button('C')).toHaveFocus();
    expect(pressRowAction('delete')).toBe(true);
    expect(onDelete.mock.calls).toEqual([['C']]);
  });

  it('skips a button that is off, and takes the link', () => {
    render(
      <ul>
        <li data-shortcut-row>
          <button type="button" disabled>
            Confirmar
          </button>
          <a href="#editar">Editar</a>
        </li>
      </ul>,
    );
    key('ArrowDown');
    expect(screen.getByRole('link')).toHaveFocus();
  });

  it('skips the rows of a list that is not on screen', () => {
    // jsdom has no layout, so the row says itself that it is hidden.
    render(<List names={['A', 'B']} />);
    const row = button('A').closest('li') as HTMLElement;
    row.checkVisibility = () => false;
    key('ArrowDown');
    expect(button('B')).toHaveFocus();
  });
});

describe('pressRowAction', () => {
  it('presses the button of the marked row', () => {
    render(<List names={['A', 'B']} />);
    key('ArrowDown');
    key('ArrowDown');
    expect(pressRowAction('delete')).toBe(true);
    expect(onDelete.mock.calls).toEqual([['B']]);
  });

  it('does nothing without a marked row, also after a click on one', () => {
    render(<List names={['A']} />);
    expect(pressRowAction('delete')).toBe(false);
    click(button('A'));
    expect(pressRowAction('delete')).toBe(false);
    expect(onDelete).not.toHaveBeenCalled();
  });

  describe('when the row has asked before a delete, and the answer was no', () => {
    /** As in Capturas: the question takes the place of the buttons of the row. */
    function RowThatAsks() {
      const [asking, setAsking] = useState(false);
      const ask = useRef<HTMLButtonElement>(null);
      const cancel = () => {
        flushSync(() => setAsking(false));
        ask.current?.focus();
      };
      return (
        <ul>
          <li data-shortcut-row>
            {asking ? (
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- as in the app
              <button key="no" type="button" onClick={cancel} autoFocus>
                Cancelar
              </button>
            ) : (
              <button
                key="ask"
                ref={ask}
                type="button"
                data-shortcut="delete"
                onClick={() => setAsking(true)}
              >
                Eliminar
              </button>
            )}
          </li>
        </ul>
      );
    }
    const press = (name: string) => {
      expect(button(name)).toHaveFocus();
      fireEvent.click(button(name));
    };
    const pressDelete = () => {
      fireEvent.keyDown(button('Eliminar'), { key: 'Backspace' });
      let pressed = false;
      act(() => {
        pressed = pressRowAction('delete');
      });
      return pressed;
    };
    const sayNo = () => {
      fireEvent.keyDown(button('Cancelar'), { key: 'Enter' });
      press('Cancelar');
      expect(button('Eliminar')).toHaveFocus();
    };

    it('asks again when the keys reached the row', () => {
      render(<RowThatAsks />);
      key('ArrowDown');
      expect(pressDelete()).toBe(true);
      sayNo();
      expect(pressDelete()).toBe(true);
      expect(button('Cancelar')).toHaveFocus();
    });

    it('does nothing when the row was clicked', () => {
      render(<RowThatAsks />);
      key('ArrowDown');
      click(button('Eliminar'));
      press('Eliminar');
      sayNo();
      expect(pressDelete()).toBe(false);
    });
  });

  it('does nothing for a row that is being saved', () => {
    const { rerender } = render(<List names={['A']} />);
    key('ArrowDown');
    rerender(<List names={['A']} busy={['A']} />);
    expect(pressRowAction('delete')).toBe(false);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('does nothing when the button is missing or off', () => {
    render(
      <ul>
        <li data-shortcut-row>
          <button type="button">A</button>
          <button type="button" data-shortcut="delete" disabled>
            Eliminar
          </button>
        </li>
      </ul>,
    );
    key('ArrowDown');
    expect(pressRowAction('delete')).toBe(false);
    expect(pressRowAction('edit')).toBe(false);
  });

  it('presses the panel beside the list when the row has no button', () => {
    const edit = jest.fn();
    render(
      <>
        <ul>
          <li data-shortcut-row>
            <button type="button">Gimnasio</button>
          </li>
          <li data-shortcut-row>
            <button type="button">Alquiler</button>
            <button type="button" data-shortcut="edit">
              Editar Alquiler
            </button>
          </li>
        </ul>
        <aside>
          <button type="button" data-shortcut="edit" onClick={edit}>
            Editar
          </button>
        </aside>
      </>,
    );
    key('ArrowDown');
    expect(pressRowAction('edit')).toBe(true);
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it('never presses the button of another row', () => {
    render(
      <ul>
        <li data-shortcut-row>
          <button type="button">A</button>
        </li>
        <Row name="B" />
      </ul>,
    );
    key('ArrowDown');
    expect(pressRowAction('delete')).toBe(false);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('acts only in the open window', () => {
    const closeWindow = jest.fn();
    render(
      <>
        <List names={['A']} />
        <div role="dialog" data-state="open">
          <button type="button" onClick={closeWindow}>
            Cerrar
          </button>
        </div>
      </>,
    );
    key('ArrowDown');
    expect(pressRowAction('delete')).toBe(false);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('presses the button of the record in the open window', () => {
    const inWindow = jest.fn();
    render(
      <>
        <List names={['A']} />
        <div role="dialog" data-state="open">
          <button type="button" data-shortcut="delete" onClick={inWindow}>
            Eliminar
          </button>
        </div>
      </>,
    );
    expect(pressRowAction('delete')).toBe(true);
    expect(inWindow).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });
});
