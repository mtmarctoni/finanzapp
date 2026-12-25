import { render } from '@testing-library/react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

// Safari skips a button or a link with Tab when it has no tabIndex of its own.
it.each([
  ['a button', <Button key="1">Cancelar</Button>],
  [
    'a link that looks like a button',
    <Button key="2" asChild>
      <a href="https://example.com">Ayuda</a>
    </Button>,
  ],
  ['a tick box', <Checkbox key="3" />],
  [
    'the X of a window',
    <Dialog key="4" open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Etiquetas</DialogTitle>
      </DialogContent>
    </Dialog>,
  ],
])('reaches %s with Tab in Safari', (_name, ui) => {
  render(ui);
  expect(document.querySelector('button, a')).toHaveAttribute('tabindex', '0');
});

it('leaves out a button that says so', () => {
  render(<Button tabIndex={-1}>Cancelar</Button>);
  expect(document.querySelector('button')).toHaveAttribute('tabindex', '-1');
});
