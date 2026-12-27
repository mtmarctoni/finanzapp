import { ArrowUpRight, ChevronLeft } from 'lucide-react';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { PageHeader } from '@/components/page-header';
import { GoLink } from '@/components/shortcuts/page-change';
import { WhatsNew } from '@/components/whats-new';
import { WHATS_NEW } from '@/config/whats-new';

export const metadata = {
  title: 'Novedades | FinanzApp',
  description: 'Qué trae cada versión de FinanzApp',
};

export default async function WhatsNewPage() {
  const session = await getServerSession(authOptions);
  // AuthProvider opens the sign-in page. A redirect here would race with it.
  if (!session?.user.id) return null;

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader
        className="flex-wrap" // On a narrow phone the link goes under the title.
        eyebrow={
          <GoLink
            href="/user"
            tabIndex={0} // Safari skips a link without it.
            className="-ml-1 inline-flex items-center gap-0.5 text-subtle transition-colors hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Perfil
          </GoLink>
        }
        title="Novedades"
        actions={
          <a
            href="https://github.com/mtmarctoni/finanzapp/releases"
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={0}
            className="inline-flex items-center gap-1 text-[13px] text-subtle transition-colors hover:text-foreground"
          >
            Notas técnicas en GitHub
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </a>
        }
      />
      <WhatsNew releases={WHATS_NEW} />
    </div>
  );
}
