import { type NightEvent, type TicketSale, ticketsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, MoneyField, QueryView, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'

/** The kinds of ticket of a night, and whether guests can buy them from the venue's page. */
export function TicketSaleCard({ event }: { event: NightEvent }) {
  const sale = useApi(ticketsApi.sale, { params: { id: event.id }, live: ['nightlife'] })
  return (
    <QueryView query={sale}>{(data) => <Editor key={event.id} eventId={event.id} sale={data} />}</QueryView>
  )
}

interface Row {
  id: string
  name: string
  nameAr: string
  priceFils: number | null
  places: string
  taken: number
}

function Editor({ eventId, sale }: { eventId: string; sale: TicketSale }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [online, setOnline] = useState(sale.online)
  const [rows, setRows] = useState<Row[]>(
    sale.tiers.map((tier) => ({
      ...tier,
      name: tier.name === tier.nameAr ? '' : tier.name,
      nameAr: tier.nameAr ?? '',
      places: String(tier.places),
    })),
  )
  const save = useAction(ticketsApi.saveSale, {
    refreshes: [ticketsApi.sale],
    onDone: () => toast('done', t('common:saved')),
  })
  const change = (id: string, part: Partial<Row>) =>
    setRows(rows.map((r) => (r.id === id ? { ...r, ...part } : r)))
  const ready = rows.every((r) => (r.name.trim() || r.nameAr.trim()) && r.priceFils && Number(r.places) > 0)
  const submit = () =>
    save.mutate(
      {
        params: { id: eventId },
        body: {
          online,
          tiers: rows.map((r) => ({
            id: r.id,
            name: r.name,
            nameAr: r.nameAr || null,
            priceFils: r.priceFils ?? 0,
            places: Math.floor(Number(r.places)),
          })),
        },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <Card title={t('sale.title')} className="mt-5">
      <div className="grid gap-4">
        <p className="text-ink-soft">{t('sale.intro')}</p>
        {rows.map((row) => (
          <fieldset key={row.id} className="grid gap-3 rounded-card border border-line p-3 sm:grid-cols-4">
            <legend className="sr-only">{row.name || row.nameAr || t('sale.new_kind')}</legend>
            <TextField
              label={t('sale.name')}
              value={row.name}
              onChange={(e) => change(row.id, { name: e.target.value })}
            />
            <TextField
              label={t('sale.name_ar')}
              dir="rtl"
              lang="ar"
              value={row.nameAr}
              onChange={(e) => change(row.id, { nameAr: e.target.value })}
            />
            <MoneyField
              label={t('sale.price')}
              value={row.priceFils}
              onChange={(priceFils) => change(row.id, { priceFils })}
            />
            <TextField
              label={t('sale.places')}
              inputMode="numeric"
              dir="ltr"
              hint={row.taken > 0 ? t('sale.taken', { count: row.taken }) : undefined}
              value={row.places}
              onChange={(e) => change(row.id, { places: e.target.value })}
            />
            {row.taken === 0 && (
              <Button
                variant="quiet"
                className="justify-self-start"
                onClick={() => setRows(rows.filter((r) => r.id !== row.id))}
              >
                {t('sale.remove')}
              </Button>
            )}
          </fieldset>
        ))}
        <Button
          variant="secondary"
          className="justify-self-start"
          onClick={() =>
            setRows([...rows, { id: newId(), name: '', nameAr: '', priceFils: null, places: '', taken: 0 }])
          }
        >
          {t('sale.add')}
        </Button>
        <Toggle label={t('sale.online')} checked={online} onChange={setOnline} />
        {!sale.payable && <p className="text-warn">{t('sale.not_payable')}</p>}
        {sale.online && (
          <p>
            {t('sale.link')}{' '}
            <a
              className="font-semibold text-brand underline"
              href={sale.url}
              target="_blank"
              rel="noreferrer"
            >
              <bdi dir="ltr">{sale.url}</bdi>
            </a>
          </p>
        )}
        <Button className="justify-self-start" disabled={!ready} busy={save.isPending} onClick={submit}>
          {t('sale.save')}
        </Button>
      </div>
    </Card>
  )
}
