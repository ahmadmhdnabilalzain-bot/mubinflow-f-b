import { channelsApi } from '@mubinflow/contracts'
import { type Fils, localDate, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, MoneyField, SelectField, Table, TextField } from '@/shared/ui'

/** Advertising bought from the apps, which comes off what each one leaves. */
export function AdSpendCard({ from, to }: { from: string; to: string }) {
  const t = useT('channels')
  const format = useFormat()
  const apps = useApi(channelsApi.apps)
  const entries = useApi(channelsApi.adSpend, { query: { from, to } })
  const [appId, setAppId] = useState('')
  const [day, setDay] = useState(() => localDate(new Date()))
  const [amount, setAmount] = useState<Fils | null>(null)
  const [note, setNote] = useState('')
  // One id per entry on the screen, so that pressing twice writes it once.
  const [id, setId] = useState(() => newId())
  const refreshes = [channelsApi.adSpend, channelsApi.profit]
  const add = useAction(channelsApi.addAdSpend, {
    refreshes,
    onDone: () => {
      setAmount(null)
      setNote('')
      setId(newId())
    },
  })
  const reverse = useAction(channelsApi.reverseAdSpend, { refreshes })
  const chosen = appId || apps.data?.apps[0]?.id || ''

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (amount && chosen) {
      add.mutate({ params: { id }, body: { appId: chosen, day, amountFils: amount, note } })
    }
  }

  return (
    <section className="grid gap-3 rounded-card border border-line bg-surface p-4" data-testid="ads">
      <h2 className="font-semibold">{t('ads.title')}</h2>
      <p className="text-ink-soft">{t('ads.intro')}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={submit} data-no-print>
        <div className="w-48">
          <SelectField
            label={t('profit.app')}
            value={chosen}
            onChange={(e) => setAppId(e.target.value)}
            options={(apps.data?.apps ?? []).map((a) => ({ value: a.id, label: a.name }))}
          />
        </div>
        <TextField type="date" label={t('ads.day')} value={day} onChange={(e) => setDay(e.target.value)} />
        <div className="w-36">
          <MoneyField label={t('ads.amount')} value={amount} onChange={setAmount} />
        </div>
        <div className="w-48">
          <TextField label={t('ads.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" variant="secondary" busy={add.isPending} disabled={!amount || !chosen}>
          {t('ads.add')}
        </Button>
      </form>
      {(entries.data?.length ?? 0) > 0 && (
        <Table
          caption={t('ads.title')}
          rows={entries.data ?? []}
          rowKey={(e) => e.id}
          columns={[
            { key: 'day', header: t('ads.day'), cell: (e) => format.date(e.day) },
            { key: 'app', header: t('profit.app'), cell: (e) => e.appName },
            { key: 'note', header: t('ads.note'), optional: true, cell: (e) => e.note },
            {
              key: 'amount',
              header: t('ads.amount'),
              align: 'end',
              cell: (e) => format.amount(e.amountFils),
            },
            {
              key: 'back',
              header: '',
              align: 'end',
              cell: (e) =>
                e.settled ? null : (
                  <Button variant="secondary" onClick={() => reverse.mutate({ params: { id: e.id } })}>
                    {t('ads.take_back')}
                  </Button>
                ),
            },
          ]}
        />
      )}
    </section>
  )
}
