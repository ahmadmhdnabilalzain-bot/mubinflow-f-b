import { packingApi } from '@mubinflow/contracts'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { EmptyState, QueryView } from '@/shared/ui'

/** A screen riders can read from the door: which orders are ready, and which are still being made. */
export default function RidersPage() {
  const t = useT('segments')
  const bags = useApi(packingApi.bags, { live: ['segments'], every: 30_000 })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('riders.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <QueryView query={bags}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title={t('packing.none')} />
            ) : (
              <div className="grid gap-6 lg:grid-cols-2">
                {(['ready', 'packing'] as const).map((status) => (
                  <section key={status}>
                    <h2 className="mb-3 text-2xl font-semibold">{t(`riders.${status}`)}</h2>
                    <ul className="grid gap-3">
                      {rows
                        .filter((b) => b.status === status)
                        .map((b) => (
                          <li
                            key={b.id}
                            className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-4"
                          >
                            <span className="text-5xl font-bold num">{b.orderNumber}</span>
                            <span className="text-2xl">
                              {b.rider ?? b.customer ?? t(`channel.${b.channel}`)}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </section>
                ))}
              </div>
            )
          }
        </QueryView>
      </div>
    </div>
  )
}
