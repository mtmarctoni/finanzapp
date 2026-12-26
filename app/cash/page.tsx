import { PageHeader } from '@/components/page-header';
import { SafeboxFormSheet } from '@/components/safebox/safebox-form-sheet';
import { SafeboxHistory } from '@/components/safebox/safebox-history';
import { SafeboxOverview } from '@/components/safebox/safebox-overview';

export const metadata = {
  title: 'Caja débil | FinanzApp',
  description:
    'Controla el efectivo de tu caja: saldo esperado, ingresos, retiradas y recuentos',
};

export default function CashPage() {
  return (
    <>
      <PageHeader title="Caja débil" eyebrow="Efectivo" />

      <div className="space-y-8">
        <SafeboxOverview />
        <SafeboxHistory />
      </div>

      <SafeboxFormSheet />
    </>
  );
}
