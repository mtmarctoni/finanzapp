import {
  euroInput,
  numberInput,
  readEuros,
  readNumber,
} from '@/lib/entries/amount';

/** A field, as a person uses it: every key, paste and deletion is a change. */
function open(input: typeof euroInput, stored: number | string = '') {
  let value = stored;
  const props = () => input(value, (typed) => (value = typed));
  const change = (text: string, cursor = text.length) =>
    props().onChange({ target: { value: text, selectionEnd: cursor } });
  return {
    text: () => props().value,
    value: () => value,
    type: (keys: string) => {
      for (const key of keys) change(props().value + key);
    },
    paste: (text: string) => change(text),
    /** Puts a key after the first `at` characters. */
    typeAt: (at: number, key: string) => {
      const text = props().value;
      change(text.slice(0, at) + key + text.slice(at), at + 1);
    },
    /** Backspace after the first `at` characters. */
    deleteAt: (at: number) => {
      const text = props().value;
      change(text.slice(0, at - 1) + text.slice(at), at - 1);
    },
  };
}

describe('an amount in euros', () => {
  it.each([
    ['12,5', '12,5', 12.5],
    ['12.5', '12.5', 12.5],
    ['12.50', '12.50', 12.5],
    ['1234,56', '1234,56', 1234.56],
    ['1.234,56', '1.234,56', 1234.56],
    ['1.234.567', '1.234.567', 1234567],
    ['1.234.567,89', '1.234.567,89', 1234567.89],
    ['1.234', '1.234', 1234],
    ['12.500', '12.500', 12500],
    ['1,234', '1,23', 1.23],
    ['0.123', '0.12', 0.12],
    ['0,123', '0,12', 0.12],
    ['1.234,567', '1.234,56', 1234.56],
    [',5', ',5', 0.5],
  ])('reads %s, typed or pasted', (keys, text, euros) => {
    const typed = open(euroInput);
    typed.type(keys);
    expect(typed.text()).toBe(text);
    expect(readEuros(typed.value())).toBe(euros);

    const pasted = open(euroInput, '999,99');
    pasted.paste(keys);
    expect(pasted.text()).toBe(text);
    expect(readEuros(pasted.value())).toBe(euros);
  });

  it.each([
    ['1.234,56 €', '1.234,56', 1234.56],
    ['  12,50 EUR', '12,50', 12.5],
    ['1 234,56', '1234,56', 1234.56],
    ['1,234.56', '1,234.56', 1234.56],
    ['1,234,567', '1,234,567', 1234567],
  ])('reads a pasted %s', (pasted, text, euros) => {
    const field = open(euroInput);
    field.paste(pasted);
    expect(field.text()).toBe(text);
    expect(readEuros(field.value())).toBe(euros);
  });

  it.each(['1.2345', '1.34,56', '12.34.56', '1234.567', '1.234,5,6', '.', ','])(
    'keeps %s, but cannot read it',
    (keys) => {
      const typed = open(euroInput);
      typed.type(keys);
      expect(typed.text()).toBe(keys);
      expect(readEuros(typed.value())).toBeNaN();
    },
  );

  it('never reads 1,234.56 typed key by key as another number', () => {
    const field = open(euroInput);
    field.type('1,234.56');
    expect(field.text()).toBe('1,23.56');
    expect(readEuros(field.value())).toBeNaN();
  });

  it('reads an empty field as zero', () => {
    expect(readEuros('')).toBe(0);
  });

  it('keeps what is there when a digit follows 1.234', () => {
    const field = open(euroInput);
    field.type('1.234');
    field.type('5');
    expect(field.text()).toBe('1.2345');
    field.deleteAt(6);
    expect(readEuros(field.value())).toBe(1234);
  });

  it('corrects a digit in the middle, whatever comes first', () => {
    const deleteFirst = open(euroInput);
    deleteFirst.type('10.500');
    deleteFirst.deleteAt(1);
    expect(deleteFirst.text()).toBe('0.500');
    expect(readEuros(deleteFirst.value())).toBeNaN();
    deleteFirst.typeAt(0, '2');
    expect(readEuros(deleteFirst.value())).toBe(20500);

    const typeFirst = open(euroInput);
    typeFirst.type('12,34');
    typeFirst.typeAt(3, '9');
    expect(typeFirst.text()).toBe('12,934');
    expect(readEuros(typeFirst.value())).toBeNaN();
    typeFirst.deleteAt(5);
    expect(readEuros(typeFirst.value())).toBe(12.94);
  });

  it('takes at most nine whole digits', () => {
    const typed = open(euroInput);
    typed.type('1234567890,12');
    expect(typed.text()).toBe('123456789,12');

    const pasted = open(euroInput, '5');
    pasted.paste('1.234.567.890');
    expect(pasted.text()).toBe('5');

    const joined = open(euroInput);
    joined.type('123456789,12');
    joined.deleteAt(10);
    expect(joined.text()).toBe('12345678912');
    expect(readEuros(joined.value())).toBeNaN();
  });

  it('shows a stored number with a comma and no dots', () => {
    expect(open(euroInput, 1234.5).text()).toBe('1234,5');
    expect(open(euroInput, 0).text()).toBe('');
  });

  it('keeps a stored number with three decimals until it is changed', () => {
    const field = open(euroInput, 12.345);
    expect(field.text()).toBe('12,345');
    field.type('x');
    field.type('6');
    expect(field.value()).toBe(12.345);
    expect(readEuros(field.value())).toBe(12.345);

    field.deleteAt(6);
    expect(readEuros(field.value())).toBe(12.34);
  });
});

describe('a number of Cripto', () => {
  it.each([
    ['12,5', 12.5],
    ['12.5', 12.5],
    ['1.234,56', 1234.56],
    ['1.234.567', 1234567],
    ['1.234', 1.234],
    ['12.500', 12.5],
    ['1,234', 1.234],
    ['0.123', 0.123],
    ['1.2345', 1.2345],
    ['0,00000001', 0.00000001],
    ['1,234.56', 1234.56],
  ])('reads %s, typed or pasted', (keys, number) => {
    const typed = open(numberInput);
    typed.type(keys);
    expect(typed.text()).toBe(keys);
    expect(readNumber(typed.value())).toBe(number);

    const pasted = open(numberInput, 999.99);
    pasted.paste(`${keys} ETH`);
    expect(pasted.text()).toBe(keys);
    expect(readNumber(pasted.value())).toBe(number);
  });

  it.each([
    ['1.234,56', '1.234,56', 1234.56],
    ['05', '5', 5],
    [',5', '0,5', 0.5],
  ])('reads %s, typed after the 0 of a new one', (keys, text, number) => {
    const field = open(numberInput, 0);
    field.type(keys);
    expect(field.text()).toBe(text);
    expect(readNumber(field.value())).toBe(number);
  });

  it.each(['1.34,56', '12.34.56', ','])('cannot read %s', (keys) => {
    const field = open(numberInput);
    field.type(keys);
    expect(field.text()).toBe(keys);
    expect(readNumber(field.value())).toBeNaN();
  });

  it('reads a tiny quantity as a spreadsheet writes it', () => {
    const field = open(numberInput);
    field.paste('1,5E-07 BTC');
    expect(readNumber(field.value())).toBe(1.5e-7);
  });

  it('shows a stored number in full, also zero and a tiny one', () => {
    expect(open(numberInput, 0).text()).toBe('0');
    expect(open(numberInput, 0.1).text()).toBe('0,1');
    expect(open(numberInput, 1e-8).text()).toBe('0,00000001');
    expect(open(numberInput, 33.33333333).text()).toBe('33,33333333');
  });
});
