import { orderingApi, type Ticket } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useFoodWords, useOptionsText } from '@/entities/order'
import { fileUrl, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Dialog, QueryView } from '@/shared/ui'

/** How to make one dish of a ticket. The ticket's allergy warning stays on top of it. */
export function RecipeDialog({
  ticket,
  lineId,
  onClose,
}: {
  ticket: Ticket
  lineId: string
  onClose: () => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const words = useFoodWords()
  const optionsText = useOptionsText()
  const format = useFormat()
  const { reading } = useI18n()
  const card = useApi(orderingApi.recipeCard, {
    params: { id: lineId },
    query: { language: reading },
    live: ['stock', 'catalog'],
  })
  const line = ticket.lines.find((l) => l.id === lineId)
  const amount = (qty: number, unit: string) => `${format.number(qty / 1_000)} ${t(`unit.${unit}`)}`
  return (
    <Dialog open onClose={onClose} title={line ? localName(line) : t('kds.recipe')}>
      {ticket.allergies.length > 0 && (
        <p
          role="alert"
          className="sticky top-0 z-10 mb-3 flex items-center gap-2 rounded-control bg-danger px-3 py-2 text-xl font-bold text-on-danger"
        >
          <TriangleAlert className="size-7 shrink-0" aria-hidden />
          {t('allergy.kitchen', { allergens: words.allergens(ticket.allergies) })}
        </p>
      )}
      <QueryView query={card}>
        {(data) => (
          <div className="grid gap-4 text-xl">
            {data.platePhotoIds.length > 0 ? (
              <section aria-label={t('kds.plate')} className="grid gap-2">
                <h3 className="font-semibold">{t('kds.plate')}</h3>
                {data.platePhotoIds.map((id, i) => (
                  <img
                    key={id}
                    src={fileUrl(id, 640)}
                    alt={t('kds.plate_photo', { number: i + 1 })}
                    className="w-full rounded-card object-cover"
                  />
                ))}
              </section>
            ) : (
              data.pictureFileId && (
                <img
                  src={fileUrl(data.pictureFileId, 640)}
                  alt=""
                  className="max-h-56 w-full rounded-card object-cover"
                />
              )
            )}
            {data.options.length > 0 && <p className="font-semibold">{optionsText(data.options)}</p>}
            {data.leaveOut.length > 0 && (
              <p className="font-bold text-danger">
                {t('line.leave_out', { what: data.leaveOut.map(words.tag).join(t('list_comma')) })}
              </p>
            )}
            {data.note && <p className="font-semibold">{data.note}</p>}
            <section>
              <h3 className="font-semibold">
                {data.soldBy === 'weight'
                  ? t('kds.amounts_for', { amount: amount(data.qty / 1_000, 'g') })
                  : t('kds.amounts_portion')}
              </h3>
              {data.ingredients.length === 0 ? (
                <p className="text-ink-soft">{t('kds.no_recipe')}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {data.ingredients.map((i) => (
                    <li key={i.name} className="flex justify-between gap-3 py-1.5">
                      <span>{localName(i)}</span>
                      <span className="font-semibold num">{amount(i.qty, i.unit)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {data.steps.length > 0 && (
              <section>
                <h3 className="font-semibold">{t('kds.steps')}</h3>
                <ol className="list-decimal ps-6" dir="auto" lang={data.stepsLanguage ?? undefined}>
                  {data.steps.map((step) => (
                    <li key={step} className="py-1.5">
                      {step}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {data.allergens.length > 0 && (
              <p>
                <span className="font-semibold">{t('kds.allergens')}</span> {words.allergens(data.allergens)}
              </p>
            )}
          </div>
        )}
      </QueryView>
    </Dialog>
  )
}
