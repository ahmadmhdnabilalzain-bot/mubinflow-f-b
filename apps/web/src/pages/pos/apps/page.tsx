import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'
import { OrdersBoard } from '@/features/channels/orders-board'
import { useT } from '@/shared/i18n'

export default function AppOrdersScreen() {
  const t = useT('channels')
  return (
    <div className="h-full overflow-y-auto p-4">
      <header className="mb-4 flex items-center gap-3">
        <Link
          to="/"
          className="grid size-14 place-items-center rounded-control hover:bg-sunken"
          aria-label={t('back')}
        >
          <ArrowLeft className="size-6 rtl:rotate-180" aria-hidden />
        </Link>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
      </header>
      <main>
        <OrdersBoard />
      </main>
    </div>
  )
}
