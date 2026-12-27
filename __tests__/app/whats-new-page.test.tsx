/** @jest-environment node */

import { getServerSession } from 'next-auth';
import { renderToStaticMarkup } from 'react-dom/server';

import WhatsNewPage from '@/app/whats-new/page';
import { WHATS_NEW } from '@/config/whats-new';

jest.mock('next-auth');
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const signedInAs = (user: { id: string } | null) =>
  (getServerSession as jest.Mock).mockResolvedValue(user && { user });

describe('Novedades: the page', () => {
  it('shows nothing before the sign-in', async () => {
    signedInAs(null);
    expect(await WhatsNewPage()).toBeNull();
  });

  it('shows every release', async () => {
    signedInAs({ id: 'u-1' });
    const html = renderToStaticMarkup(await WhatsNewPage());
    expect(html.match(/<h2/g)).toHaveLength(WHATS_NEW.length);
  });
});
