import { render, screen, within } from '@testing-library/react';

import { WhatsNew } from '@/components/whats-new';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

function renderReleases() {
  render(
    <WhatsNew
      releases={[
        {
          date: '2026-03-02',
          title: 'Caja nueva',
          href: '/cash',
          added: ['Cuenta el dinero.', 'Mira la diferencia.'],
          fixed: ['El total es correcto.'],
        },
        {
          date: '2026-03-02',
          title: 'Más rápida',
          improved: ['La app abre antes.'],
        },
        { date: '2026-02-28', title: 'Más segura', fixed: ['Todo al día.'] },
      ]}
    />,
  );
  return screen
    .getAllByRole('heading', { level: 2 })
    .map((title) => title.closest('li') as HTMLElement);
}

/** The classes that give an element its color, such as `text-blue-700`. */
function colorOf(element: Element | null) {
  return element?.className.match(/\S*text-[a-z]+-\d+/g)?.join(' ');
}

describe('Novedades: the releases', () => {
  it('shows the lines of a release under New, Improvements and Fixes', () => {
    const [first, second] = renderReleases();

    const groups = within(first).getAllByRole('heading', { level: 3 });
    expect(groups.map((group) => group.textContent)).toEqual([
      'Nuevo',
      'Arreglos',
    ]);
    const lines = within(first).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual([
      'Cuenta el dinero.',
      'Mira la diferencia.',
      'El total es correcto.',
    ]);
    expect(
      within(second).getByRole('heading', { level: 3, name: 'Mejoras' }),
    ).toBeInTheDocument();
  });

  it('colors each kind of change, and the dot like the first kind of its release', () => {
    const [first, second, third] = renderReleases().map((item) => ({
      dot: colorOf(item.querySelector('[aria-hidden].rounded-full')),
      labels: within(item).getAllByRole('heading', { level: 3 }).map(colorOf),
    }));
    const added = first.labels[0];
    const improved = second.labels[0];
    const fixed = third.labels[0];

    expect(new Set([added, improved, fixed]).size).toBe(3);
    expect(first).toEqual({ dot: added, labels: [added, fixed] });
    expect(second).toEqual({ dot: improved, labels: [improved] });
    expect(third).toEqual({ dot: fixed, labels: [fixed] });
  });

  it('opens the screen that a release is about, when there is one', () => {
    renderReleases();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName('Caja nueva');
    expect(links[0]).toHaveAttribute('href', '/cash');
  });

  it('dates every release, and shows the date of a day once', () => {
    const dates = renderReleases().map((item) =>
      within(item).getByRole('time'),
    );
    expect(dates.map((date) => date.textContent)).toEqual([
      '2 mar 2026',
      '2 mar 2026',
      '28 feb 2026',
    ]);
    // Only a screen reader gets the date that is already on screen.
    expect(dates.map((date) => date.classList.contains('sr-only'))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('marks the newest release only', () => {
    const [first] = renderReleases();
    expect(screen.getAllByText('Última')).toEqual([
      within(first).getByText('Última'),
    ]);
  });
});
