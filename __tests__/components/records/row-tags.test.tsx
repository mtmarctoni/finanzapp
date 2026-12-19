import { render, screen } from '@testing-library/react';

import { RowTags } from '@/components/records/row-tags';

describe('RowTags', () => {
  it('renders nothing without tags', () => {
    const { container } = render(<RowTags tags={[]} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/Etiquetas:/)).not.toBeInTheDocument();
  });

  it('shows every tag when there are two', () => {
    render(<RowTags tags={['GSX', 'Viaje']} />);
    expect(screen.getByText('GSX')).toBeInTheDocument();
    expect(screen.getByText('Viaje')).toBeInTheDocument();
    expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
  });

  it('shows three tags and +2 for five tags', () => {
    render(<RowTags tags={['a', 'b', 'c', 'd', 'e']} />);
    expect(screen.getByText('a')).toBeInTheDocument();
    expect(screen.getByText('c')).toBeInTheDocument();
    expect(screen.queryByText('d')).not.toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByText('y 2 más')).toHaveClass('sr-only');
  });

  it('has a hidden prefix for screen readers', () => {
    render(<RowTags tags={['GSX']} />);
    expect(screen.getByText(/Etiquetas:/)).toHaveClass('sr-only');
  });

  it('is plain text, not buttons or links', () => {
    render(<RowTags tags={['GSX', 'Viaje', 'x', 'y']} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
