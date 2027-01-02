import { catalogApi, insightsApi, type NeighbourDish, NeighbourPriceInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { tradingDay } from '@/shared/lib/trading-day'
import {
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  TextField,
} from '@/shared/ui'

/** What places nearby ask for the same things, noted by hand, beside what we ask. */
export function NeighboursView() {
  const t = useT('insights')
  const localName = useLocalName()
  const { me, branch, can } = useSession()
  const [branchId, setBranchId] = useState(branch.id)
  const [noting, setNoting] = useState(false)
  const query = useApi(insightsApi.neighbourPrices, { query: { branchId } })
  const add = can('insights.plan') ? (
    <Button onClick={() => setNoting(true)}>{t('neighbours.add')}</Button>
  ) : undefined
  return (
    <div className="grid gap-3 lg:max-w-3xl">
      {me.branches.length > 1 && (
        <div className="w-52">
          <SelectField
            label={t('common:branch')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
          />
        </div>
      )}
      <QueryView query={query}>
        {(dishes) =>
          dishes.length === 0 ? (
            <EmptyState title={t('neighbours.empty')} body={t('neighbours.empty_body')} action={add} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2" data-no-print>
                {add}
                <Export dishes={dishes} />
                <PrintButton />
              </div>
              {dishes.map((dish) => (
                <Dish key={dish.itemId} dish={dish} />
              ))}
            </>
          )
        }
      </QueryView>
      {noting && <NoteDialog branchId={branchId} onClose={() => setNoting(false)} />}
    </div>
  )
}

function Export({ dishes }: { dishes: NeighbourDish[] }) {
  const t = useT('insights')
  const localName = useLocalName()
  const rows = dishes.flatMap((d) => d.places.map((p) => ({ ...p, dish: localName(d), ours: d.oursFils })))
  return (
    <ExportButton
      fileName="neighbours"
      rows={rows}
      columns={[
        { header: t('neighbours.dish'), value: (r) => r.dish },
        { header: t('neighbours.place'), value: (r) => r.place },
        { header: t('neighbours.their_price'), value: (r) => r.priceFils, kind: 'money' },
        { header: t('neighbours.ours'), value: (r) => r.ours, kind: 'money' },
        { header: t('neighbours.seen'), value: (r) => r.seenOn, kind: 'date' },
      ]}
    />
  )
}

function Dish({ dish }: { dish: NeighbourDish }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { can } = useSession()
  const remove = useAction(insightsApi.removeNeighbourPrice, { refreshes: [insightsApi.neighbourPrices] })
  const name = localName(dish)
  return (
    <section aria-label={name} className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <h2 className="font-semibold">
        <bdi>{name}</bdi>
      </h2>
      <p>
        {dish.oursFils === null
          ? t('neighbours.not_sold')
          : t('neighbours.compare', {
              ours: format.money(dish.oursFils),
              middle: format.money(dish.middleFils),
            })}
      </p>
      {dish.overBp !== null && (
        <p className="font-semibold">
          {t(
            dish.overBp > 0
              ? 'neighbours.dearer'
              : dish.overBp < 0
                ? 'neighbours.cheaper'
                : 'neighbours.same',
            {
              percent: format.percent(Math.abs(dish.overBp)),
            },
          )}
        </p>
      )}
      <ul className="divide-y divide-line">
        {dish.places.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
            <span>
              <bdi>{p.place}</bdi>
              <span className="block text-sm text-ink-soft">
                {format.date(p.seenOn)}
                {p.old && ` · ${t('neighbours.old')}`}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="num">{format.money(p.priceFils)}</span>
              {can('insights.plan') && (
                <Button
                  variant="quiet"
                  busy={remove.isPending}
                  onClick={() => remove.mutate({ params: { id: p.id } })}
                >
                  {t('changes.remove')}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function NoteDialog({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const t = useT('insights')
  const localName = useLocalName()
  const [id] = useState(() => newId(Date.now()))
  const [itemId, setItemId] = useState('')
  const [place, setPlace] = useState('')
  const [price, setPrice] = useState<number | null>(null)
  const [seenOn, setSeenOn] = useState(() => tradingDay())
  const items = useApi(catalogApi.listItems)
  const save = useAction(insightsApi.noteNeighbourPrice, {
    refreshes: [insightsApi.neighbourPrices],
    onDone: onClose,
  })
  const body = { branchId, itemId, place, priceFils: price ?? 0, seenOn }
  const ready = NeighbourPriceInput.safeParse(body).success
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('neighbours.add')}
      footer={
        <Button type="submit" form="neighbour" busy={save.isPending} disabled={!ready}>
          {t('neighbours.save')}
        </Button>
      }
    >
      <form
        id="neighbour"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) save.mutate({ params: { id }, body })
        }}
      >
        <SelectField
          label={t('neighbours.dish')}
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          options={[
            { value: '', label: t('trials.choose') },
            ...(items.data ?? [])
              .filter((i) => i.status === 'active')
              .map((i) => ({ value: i.id, label: localName(i) })),
          ]}
        />
        <TextField label={t('neighbours.place')} value={place} onChange={(e) => setPlace(e.target.value)} />
        <MoneyField label={t('neighbours.their_price')} value={price} onChange={setPrice} />
        <TextField
          type="date"
          label={t('neighbours.seen')}
          value={seenOn}
          max={tradingDay()}
          onChange={(e) => setSeenOn(e.target.value)}
        />
      </form>
    </Dialog>
  )
}
