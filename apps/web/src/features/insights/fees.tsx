import { insightsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField, useToast } from '@/shared/ui'

/** Rates from the venue's own contracts with the delivery apps and the card company. */
export function FeesCard() {
  const query = useApi(insightsApi.fees)
  if (!query.data) return null
  return <FeesForm key={`${query.data.aggregatorBp}-${query.data.cardBp}`} initial={query.data} />
}

const toPercent = (bp: number) => String(bp / 100)
const toBp = (text: string) => Math.round(Number(text.replace(',', '.')) * 100)

function FeesForm({ initial }: { initial: { aggregatorBp: number; cardBp: number } }) {
  const t = useT('insights')
  const toast = useToast()
  const [apps, setApps] = useState(toPercent(initial.aggregatorBp))
  const [card, setCard] = useState(toPercent(initial.cardBp))
  const save = useAction(insightsApi.saveFees, {
    refreshes: [insightsApi.fees, insightsApi.report],
    onDone: () => toast('done', t('fees.saved')),
  })
  const valid = (text: string, max: number) => /^\d+([.,]\d{1,2})?$/.test(text) && toBp(text) <= max
  const ok = valid(apps, 10_000) && valid(card, 2_000)
  return (
    <form
      className="mb-5 flex flex-wrap items-end gap-3 rounded-card border border-line bg-surface p-4"
      data-no-print
      onSubmit={(e) => {
        e.preventDefault()
        if (ok) save.mutate({ body: { aggregatorBp: toBp(apps), cardBp: toBp(card) } })
      }}
    >
      <p className="w-full text-sm text-ink-soft">{t('fees.intro')}</p>
      <div className="w-56">
        <TextField
          label={t('fees.apps')}
          inputMode="decimal"
          dir="ltr"
          value={apps}
          error={valid(apps, 10_000) ? undefined : t('fees.bad')}
          onChange={(e) => setApps(e.target.value)}
        />
      </div>
      <div className="w-56">
        <TextField
          label={t('fees.card')}
          inputMode="decimal"
          dir="ltr"
          value={card}
          error={valid(card, 2_000) ? undefined : t('fees.bad')}
          onChange={(e) => setCard(e.target.value)}
        />
      </div>
      <Button type="submit" variant="secondary" busy={save.isPending} disabled={!ok}>
        {t('fees.save')}
      </Button>
    </form>
  )
}
