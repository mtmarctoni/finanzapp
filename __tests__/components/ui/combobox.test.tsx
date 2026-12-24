import { fireEvent, render, screen } from '@testing-library/react';

import { Combobox } from '@/components/ui/combobox';

const OPTIONS = ['Salario', 'Vivienda', 'Comida'];

const onChange = jest.fn();

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  onChange.mockClear();
});

function renderField(props: Partial<React.ComponentProps<typeof Combobox>>) {
  render(
    <Combobox
      id="categoria"
      options={OPTIONS}
      value=""
      onChange={onChange}
      {...props}
    />,
  );
  return screen.getByRole('combobox');
}

const search = () => screen.getByPlaceholderText('Buscar...');

describe('the saved option', () => {
  it.each(['Vivienda', ' Vivienda '])(
    'is the first choice, so Enter right after opening changes nothing (%p)',
    (value) => {
      fireEvent.click(renderField({ value }));
      expect(screen.getByRole('option', { selected: true })).toHaveTextContent(
        'Vivienda',
      );
      fireEvent.keyDown(search(), { key: 'Enter' });
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('Vivienda');
    },
  );
});
