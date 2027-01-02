import { cafeApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, PrintButton, QueryView } from '@/shared/ui'

/** One sticker for each drink waiting, for a label printer or a sheet. */
export default function CupLabels() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const cups = useApi(cafeApi.cups)
  return (
    <main className="p-4">
      <div className="mb-4 flex items-center justify-between gap-3" data-no-print>
        <h1 className="text-xl font-semibold">{t('cafe.labels')}</h1>
        <PrintButton />
      </div>
      <QueryView query={cups}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('cafe.none')} />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {rows.map((c) => (
                <li key={c.id} className="w-56 break-inside-avoid rounded border border-line p-2 text-black">
                  <p className="text-xl font-bold">{c.name ?? `#${c.orderNumber}`}</p>
                  <p className="font-semibold">{name({ name: c.drink, nameAr: c.drinkAr })}</p>
                  {c.options && <p>{name({ name: c.options, nameAr: c.optionsAr })}</p>}
                  {c.note && <p>{c.note}</p>}
                  <p className="text-sm">
                    #{c.orderNumber} · {t('cafe.of', { index: c.index, of: c.of })} ·{' '}
                    {format.time(c.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </main>
  )
}
