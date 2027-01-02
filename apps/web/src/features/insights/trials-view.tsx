import { catalogApi, insightsApi, type PriceTrial } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Dialog, EmptyState, MoneyField, QueryView, SelectField } from '@/shared/ui'

/** A price tried on one dish in one branch for two weeks, with the answer after. */
export function TrialsView() {
  const t = useT('insights')
  const { canForAll } = useSession()
  const [trying, setTrying] = useState(false)
  const query = useApi(insightsApi.priceTrials, { live: ['tax', 'catalog'] })
  const add = canForAll('catalog.manage_prices') ? (
    <Button onClick={() => setTrying(true)}>{t('trials.add')}</Button>
  ) : undefined
  return (
    <div className="grid gap-3 lg:max-w-3xl">
      <QueryView query={query}>
        {(trials) =>
          trials.length === 0 ? (
            <EmptyState title={t('trials.empty')} body={t('trials.empty_body')} action={add} />
          ) : (
            <>
              <div>{add}</div>
              {trials.map((trial) => (
                <Trial key={trial.id} trial={trial} />
              ))}
            </>
          )
        }
      </QueryView>
      {trying && <TryDialog onClose={() => setTrying(false)} />}
    </div>
  )
}

function Trial({ trial }: { trial: PriceTrial }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { me, canForAll } = useSession()
  const stop = useAction(insightsApi.stopPriceTrial, { refreshes: [insightsApi.priceTrials] })
  const keep = useAction(insightsApi.keepPriceTrial, { refreshes: [insightsApi.priceTrials] })
  const branch = me.branches.find((b) => b.id === trial.branchId)
  const heading = t('changes.price', {
    name: localName(trial),
    from: format.money(trial.oldFils),
    to: format.money(trial.newFils),
  })
  const may = canForAll('catalog.manage_prices')
  const { answer } = trial
  const side = (label: string, s: PriceTrial['before']) => (
    <div className="grid content-start gap-1 rounded-card bg-sunken p-3">
      <h3 className="font-semibold">{label}</h3>
      <p>{t('trials.days', { count: s.days })}</p>
      <p>{t('trials.sold', { count: format.number(s.qty / 1_000) })}</p>
      <p>{t('trials.per_bills', { count: format.number(s.qtyPer100Bills / 1_000) })}</p>
      <p>{t('trials.guests', { guests: format.number(s.guests), bills: format.number(s.bills) })}</p>
      <p className="font-medium">
        {t(trial.afterCost ? 'trials.left_a_day' : 'trials.sales_a_day', {
          amount: format.money(s.perDayFils),
        })}
      </p>
    </div>
  )
  return (
    <section className="grid gap-2 rounded-card border border-line bg-surface p-4" aria-label={heading}>
      <h2 className="font-semibold">{heading}</h2>
      <p className="text-sm text-ink-soft">
        {t('trials.dates', { from: format.date(trial.startsOn), to: format.date(trial.endsOn) })}
        {me.branches.length > 1 && branch && ` · ${localName(branch)}`}
      </p>
      <p className="flex flex-wrap items-center gap-2">
        <Badge>{t(`trials.state.${trial.state}`)}</Badge>
        {answer && (
          <Badge tone={answer.verdict === 'up' ? 'good' : answer.verdict === 'down' ? 'warn' : 'neutral'}>
            {t(`trials.verdict.${answer.verdict}`)}
          </Badge>
        )}
      </p>
      {answer?.because && <p>{t(`trials.because.${answer.because}`)}</p>}
      {answer && answer.verdict !== 'unclear' && answer.changeBp !== null && (
        <p className="text-lg font-semibold">
          {t('trials.change', { percent: format.percent(answer.changeBp) })}
        </p>
      )}
      {answer && (
        <p className="text-sm text-ink-soft">
          {t(`changes.against.${answer.against}`, { percent: format.percent(answer.againstBp) })}
        </p>
      )}
      {trial.state !== 'waiting' && (
        <div className="grid gap-2 sm:grid-cols-2">
          {side(t('trials.before'), trial.before)}
          {side(t('trials.during'), trial.during)}
        </div>
      )}
      {may && (trial.state === 'waiting' || trial.state === 'running') && (
        <div>
          <Button
            variant="secondary"
            busy={stop.isPending}
            onClick={() => stop.mutate({ params: { id: trial.id } })}
          >
            {t('trials.stop')}
          </Button>
        </div>
      )}
      {may && trial.state === 'ended' && (
        <div>
          <Button busy={keep.isPending} onClick={() => keep.mutate({ params: { id: trial.id } })}>
            {t('trials.keep', { price: format.money(trial.newFils) })}
          </Button>
        </div>
      )}
    </section>
  )
}

function TryDialog({ onClose }: { onClose: () => void }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { me, branch } = useSession()
  const [id] = useState(() => newId(Date.now()))
  const [itemId, setItemId] = useState('')
  const [branchId, setBranchId] = useState(branch.id)
  const [price, setPrice] = useState<number | null>(null)
  const items = useApi(catalogApi.listItems)
  const start = useAction(insightsApi.startPriceTrial, {
    refreshes: [insightsApi.priceTrials],
    onDone: onClose,
  })
  const dishes = (items.data ?? []).filter((i) => i.status === 'active' && i.soldBy === 'portion')
  const chosen = dishes.find((i) => i.id === itemId)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (itemId && price) start.mutate({ params: { id }, body: { itemId, branchId, priceFils: price } })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('trials.add')}
      footer={
        <Button type="submit" form="trial" busy={start.isPending} disabled={!itemId || !price}>
          {t('trials.start')}
        </Button>
      }
    >
      <form id="trial" className="grid gap-4" onSubmit={submit}>
        <p className="text-ink-soft">{t('trials.how')}</p>
        <SelectField
          label={t('trials.dish')}
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          options={[
            { value: '', label: t('trials.choose') },
            ...dishes.map((i) => ({ value: i.id, label: localName(i) })),
          ]}
        />
        {chosen && <p>{t('trials.now', { price: format.money(chosen.priceFils) })}</p>}
        <MoneyField label={t('trials.new_price')} value={price} onChange={setPrice} />
        {me.branches.length > 1 && (
          <SelectField
            label={t('common:branch')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
          />
        )}
      </form>
    </Dialog>
  )
}
