import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { TagInput } from '@/components/tag-input';

function Harness({
  initial = [],
  suggestions = [],
  onChange,
}: {
  initial?: string[];
  suggestions?: string[];
  onChange?: (tags: string[]) => void;
}) {
  const [tags, setTags] = useState(initial);
  return (
    <TagInput
      id="tags"
      value={tags}
      suggestions={suggestions}
      onChange={(next) => {
        setTags(next);
        onChange?.(next);
      }}
    />
  );
}

function input() {
  return screen.getByRole('textbox');
}

function chips() {
  return screen
    .queryAllByRole('button', { name: /^Quitar etiqueta / })
    .map((button) =>
      button.getAttribute('aria-label')?.replace('Quitar etiqueta ', ''),
    );
}

describe('TagInput', () => {
  it('adds the typed tag on Enter and clears the input', () => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.change(input(), { target: { value: 'Viaje' } });
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onChange).toHaveBeenLastCalledWith(['Viaje']);
    expect(chips()).toEqual(['Viaje']);
    expect(input()).toHaveValue('');
  });

  it('adds the typed tag when a comma is typed', () => {
    render(<Harness initial={['Casa']} />);

    fireEvent.change(input(), { target: { value: 'Viaje,' } });

    expect(chips()).toEqual(['Casa', 'Viaje']);
    expect(input()).toHaveValue('');
  });

  it("reuses a suggestion's spelling", () => {
    render(<Harness suggestions={['Viaje Japón']} />);

    fireEvent.change(input(), { target: { value: 'viaje japon' } });
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(chips()).toEqual(['Viaje Japón']);
  });

  it('offers the suggestions matching what is typed', () => {
    render(<Harness suggestions={['Viaje', 'Vivienda', 'Cocina']} />);

    fireEvent.change(input(), { target: { value: 'vi' } });

    expect(screen.getByRole('button', { name: 'Viaje' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Vivienda' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Cocina' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vivienda' }));
    expect(chips()).toEqual(['Vivienda']);
  });

  it('removes a chip', () => {
    const onChange = jest.fn();
    render(<Harness initial={['Casa', 'Viaje']} onChange={onChange} />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Quitar etiqueta Casa' }),
    );

    expect(onChange).toHaveBeenLastCalledWith(['Viaje']);
    expect(chips()).toEqual(['Viaje']);
  });

  it('reaches the X of a chip with Tab in Safari', () => {
    render(<Harness initial={['Casa']} />);
    expect(
      screen.getByRole('button', { name: 'Quitar etiqueta Casa' }),
    ).toHaveAttribute('tabindex', '0');
  });

  describe('the cursor', () => {
    afterEach(() => {
      Reflect.deleteProperty(window, 'matchMedia');
    });

    function stubTouchScreen() {
      window.matchMedia = jest.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
      })) as unknown as typeof window.matchMedia;
    }

    function removeCasa() {
      const button = screen.getByRole('button', {
        name: 'Quitar etiqueta Casa',
      });
      button.focus();
      fireEvent.click(button);
    }

    function pressSuggestion() {
      fireEvent.change(input(), { target: { value: 'vi' } });
      fireEvent.click(screen.getByRole('button', { name: 'Viaje' }));
    }

    it('goes to the text box after a tag is removed', () => {
      render(<Harness initial={['Casa']} />);
      removeCasa();
      expect(input()).toHaveFocus();
    });

    it('goes to the text box after a suggested tag is pressed', () => {
      render(<Harness suggestions={['Viaje']} />);
      pressSuggestion();
      expect(chips()).toEqual(['Viaje']);
      expect(input()).toHaveFocus();
    });

    it('stays out of the text box on a touch screen', () => {
      stubTouchScreen();
      render(<Harness initial={['Casa']} suggestions={['Viaje']} />);
      removeCasa();
      expect(input()).not.toHaveFocus();
      pressSuggestion();
      expect(input()).not.toHaveFocus();
    });

    it('skips the suggested tags with Tab', () => {
      render(<Harness suggestions={['Viaje']} />);
      fireEvent.change(input(), { target: { value: 'vi' } });
      expect(screen.getByRole('button', { name: 'Viaje' }).tabIndex).toBe(-1);
    });
  });

  it('keeps the tags and shows the reason when a tag is too long', () => {
    const onChange = jest.fn();
    render(<Harness initial={['Casa']} onChange={onChange} />);

    fireEvent.change(input(), { target: { value: 'x'.repeat(41) } });
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
    expect(chips()).toEqual(['Casa']);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Etiqueta demasiado larga',
    );
  });

  describe('Cmd+Enter', () => {
    const save = jest.fn();

    beforeEach(() => {
      save.mockClear();
      window.addEventListener('keydown', save);
    });
    afterEach(() => window.removeEventListener('keydown', save));

    const pressSave = () =>
      fireEvent.keyDown(input(), { key: 'Enter', metaKey: true });

    it('adds the typed tag and lets the form save', () => {
      render(<Harness />);
      fireEvent.change(input(), { target: { value: 'Viaje' } });
      pressSave();
      expect(chips()).toEqual(['Viaje']);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('saves nothing while the typed tag is not accepted', () => {
      render(<Harness />);
      fireEvent.change(input(), { target: { value: 'x'.repeat(41) } });
      pressSave();
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(save).not.toHaveBeenCalled();
    });
  });

  it('shows the reason when there would be too many tags', () => {
    const initial = Array.from({ length: 20 }, (_, i) => `t${i}`);
    render(<Harness initial={initial} />);

    fireEvent.change(input(), { target: { value: 'otra' } });
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(chips()).toHaveLength(20);
    expect(screen.getByRole('alert')).toHaveTextContent('Demasiadas etiquetas');
  });
});
