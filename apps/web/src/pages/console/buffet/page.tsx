import { type BuffetRules, buffetApi, floorApi, type Sitting } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { CountField, ItemPicker } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  useErrorText,
  useToast,
} from '@/shared/ui'

function useFail() {
  const toast = useToast()
  const errorText = useErrorText('segments')
  return (e: unknown) => toast('error', errorText(e))
}

export default function BuffetPage() {
  const t = useT('segments')
  const may = useSession().can('segments.setup')
  const [seating, setSeating] = useState(false)
  const [setting, setSetting] = useState(false)
  // Asked again so that the minutes count down.
  const sittings = useApi(buffetApi.sittings, { live: ['segments', 'ordering'], every: 20_000 })
  const rules = useApi(buffetApi.rules, { live: ['segments'] })
  return (
    <>
      <PageHeader
        title={t('buffet.title')}
        intro={t('buffet.intro')}
        actions={
          <>
            <Button size="lg" disabled={!rules.data?.adultItemId} onClick={() => setSeating(true)}>
              {t('buffet.seat')}
            </Button>
            {may && (
              <Button size="lg" variant="secondary" onClick={() => setSetting(true)}>
                {t('buffet.prices')}
              </Button>
            )}
          </>
        }
      />
      {rules.data && !rules.data.adultItemId && (
        <p className="mb-4 text-warn">{t('errors.buffet_not_set')}</p>
      )}
      <QueryView query={sittings}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('buffet.none')} />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((s) => (
                <Party key={s.id} sitting={s} />
              ))}
            </ul>
          )
        }
      </QueryView>
      {seating && rules.data && <SeatForm rules={rules.data} onClose={() => setSeating(false)} />}
      {setting && rules.data && <RulesForm start={rules.data} onClose={() => setSetting(false)} />}
    </>
  )
}

function Party({ sitting }: { sitting: Sitting }) {
  const t = useT('segments')
  const navigate = useNavigate()
  const over = sitting.minutesLeft < 0
  return (
    <li>
      <button
        type="button"
        onClick={() => navigate(`/pos/order/${sitting.orderId}`)}
        className={cx(
          'grid min-h-24 w-full gap-1 rounded-card border-2 p-4 text-start',
          over
            ? 'border-warn bg-warn-soft'
            : sitting.warn
              ? 'border-warn bg-surface'
              : 'border-line bg-surface',
        )}
      >
        <span className="text-lg font-semibold">
          {sitting.tables ? t('buffet.table', { name: sitting.tables }) : t('buffet.no_table')}
        </span>
        <span className="text-2xl font-bold">
          {over
            ? t('buffet.over', { count: -sitting.minutesLeft })
            : t('buffet.left', { count: sitting.minutesLeft })}
        </span>
        <span className="text-ink-soft">
          {t('buffet.grown', { count: sitting.adults })} ·{' '}
          {t('buffet.young', { count: sitting.children + sitting.freeChildren })}
        </span>
      </button>
    </li>
  )
}

function SeatForm({ rules, onClose }: { rules: BuffetRules; onClose: () => void }) {
  const t = useT('segments')
  const fail = useFail()
  const [id] = useState(newId)
  const [tableId, setTable] = useState('')
  const [adults, setAdults] = useState<number | null>(2)
  const [children, setChildren] = useState<(number | null)[]>([])
  const [drinks, setDrinks] = useState<number | null>(null)
  const tables = useApi(floorApi.listTables)
  const seat = useAction(buffetApi.seat, { refreshes: [buffetApi.sittings], onDone: onClose })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    seat.mutate(
      {
        params: { id },
        body: {
          tableId: tableId || null,
          adults: adults ?? 0,
          children: children.map((c) => c ?? 0),
          drinks: drinks ?? 0,
        },
      },
      { onError: fail },
    )
  }
  const ready = ((adults ?? 0) > 0 || children.length > 0) && children.every((c) => c !== null)
  return (
    <Dialog open onClose={onClose} title={t('buffet.seat')} kind="panel">
      <form onSubmit={submit} className="grid gap-3">
        <SelectField
          label={t('buffet.which_table')}
          value={tableId}
          placeholder={t('buffet.no_table')}
          onChange={(e) => setTable(e.target.value)}
          options={(tables.data ?? []).map((x) => ({ value: x.id, label: x.name }))}
        />
        <CountField size="lg" label={t('buffet.adults')} value={adults} onChange={setAdults} />
        {children.map((c, i) => (
          // The position is the child's identity here: they have no other.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={i} className="flex items-end gap-2">
            <div className="flex-1">
              <CountField
                size="lg"
                label={t(`buffet.child_${rules.childBy}`, { n: i + 1 })}
                value={c}
                onChange={(v) => setChildren((all) => all.map((x, j) => (j === i ? v : x)))}
              />
            </div>
            <Button
              size="lg"
              variant="quiet"
              onClick={() => setChildren((all) => all.filter((_, j) => j !== i))}
            >
              {t('catering.remove_line')}
            </Button>
          </div>
        ))}
        <Button size="lg" variant="secondary" onClick={() => setChildren((all) => [...all, null])}>
          {t('buffet.add_child')}
        </Button>
        {rules.drinksItemId && (
          <CountField size="lg" label={t('buffet.drinks')} value={drinks} onChange={setDrinks} />
        )}
        <Button type="submit" size="lg" busy={seat.isPending} disabled={!ready}>
          {t('buffet.start')}
        </Button>
      </form>
    </Dialog>
  )
}

function RulesForm({ start, onClose }: { start: BuffetRules; onClose: () => void }) {
  const t = useT('segments')
  const fail = useFail()
  const [v, setV] = useState(start)
  const save = useAction(buffetApi.saveRules, { refreshes: [buffetApi.rules], onDone: onClose })
  const item = (key: 'adultItemId' | 'childItemId' | 'drinksItemId') => ({
    value: v[key] ?? '',
    onChange: (id: string) => setV((old) => ({ ...old, [key]: id || null })),
  })
  const number = (key: 'freeUnder' | 'childUpTo' | 'minutes' | 'warnMinutes') => ({
    value: v[key],
    onChange: (n: number | null) => setV((old) => ({ ...old, [key]: n ?? 0 })),
  })
  return (
    <Dialog open onClose={onClose} title={t('buffet.prices')} kind="panel">
      <div className="grid gap-3">
        <Card>
          <div className="grid gap-3">
            <ItemPicker label={t('buffet.adult_price')} optional {...item('adultItemId')} />
            <ItemPicker label={t('buffet.child_price')} optional {...item('childItemId')} />
            <ItemPicker label={t('buffet.drinks_price')} optional {...item('drinksItemId')} />
          </div>
        </Card>
        <SelectField
          label={t('buffet.child_by')}
          value={v.childBy}
          onChange={(e) => setV({ ...v, childBy: e.target.value as 'age' })}
          options={(['age', 'height'] as const).map((k) => ({ value: k, label: t(`buffet.by.${k}`) }))}
        />
        <CountField label={t('buffet.free_under')} {...number('freeUnder')} />
        <CountField label={t('buffet.child_up_to')} {...number('childUpTo')} />
        <CountField label={t('buffet.minutes')} {...number('minutes')} />
        <CountField label={t('buffet.warn')} {...number('warnMinutes')} />
        <Button busy={save.isPending} onClick={() => save.mutate({ body: v }, { onError: fail })}>
          {t('common:save')}
        </Button>
      </div>
    </Dialog>
  )
}
