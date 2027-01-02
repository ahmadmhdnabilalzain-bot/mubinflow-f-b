import { manyBranchesApi } from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { useState } from 'react'
import { ItemPicker, todayDate } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, Dialog, EmptyState, MoneyField, QueryView, TextField } from '@/shared/ui'
import { BranchPicker, useBranchName, useFailed } from './shared.tsx'

const REFRESH = [manyBranchesApi.rollouts]
const TONES = { planned: 'info', applied: 'good', ended: 'neutral', cancelled: 'neutral' } as const

export function Rollouts() {
  const t = useT('segments')
  const format = useFormat()
  const branch = useBranchName()
  const failed = useFailed()
  const rollouts = useApi(manyBranchesApi.rollouts, { live: ['segments'] })
  const end = useAction(manyBranchesApi.endRollout, { refreshes: REFRESH })
  const [adding, setAdding] = useState(false)
  const add = <Button onClick={() => setAdding(true)}>{t('head.plan_prices')}</Button>
  return (
    <div className="grid gap-3">
      <QueryView query={rollouts}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('head.no_rollouts')} action={add} />
          ) : (
            <>
              <div>{add}</div>
              {rows.map((r) => (
                <Card
                  key={r.id}
                  title={r.name}
                  actions={<Badge tone={TONES[r.status]}>{t(`head.state.${r.status}`)}</Badge>}
                >
                  <p>{t('head.from', { date: format.date(r.startsOn), count: r.prices.length })}</p>
                  <p className="mb-3 text-ink-soft">
                    <bdi>{r.branchIds.map(branch).join('، ')}</bdi>
                  </p>
                  {(r.status === 'planned' || r.status === 'applied') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => end.mutate({ params: { id: r.id } }, failed)}
                    >
                      {t(r.status === 'planned' ? 'head.call_off' : 'head.take_back')}
                    </Button>
                  )}
                </Card>
              ))}
            </>
          )
        }
      </QueryView>
      {adding && <RolloutForm onClose={() => setAdding(false)} />}
    </div>
  )
}

type Line = { key: string; menuItemId: string; priceFils: Fils | null }
const blank = (): Line => ({ key: newId(), menuItemId: '', priceFils: null })

function RolloutForm({ onClose }: { onClose: () => void }) {
  const t = useT('segments')
  const failed = useFailed()
  const groups = useApi(manyBranchesApi.branchGroups)
  const [id] = useState(newId)
  const [name, setName] = useState('')
  const [startsOn, setStartsOn] = useState(todayDate)
  const [branchIds, setBranchIds] = useState<string[]>([])
  const [lines, setLines] = useState<Line[]>([blank()])
  const plan = useAction(manyBranchesApi.planRollout, { refreshes: REFRESH, onDone: onClose })
  const change = (key: string, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const full = lines.every((l) => l.menuItemId && l.priceFils !== null)
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('head.plan_prices')}
      footer={
        <Button
          size="lg"
          busy={plan.isPending}
          disabled={!name.trim() || branchIds.length === 0 || !full}
          onClick={() =>
            plan.mutate(
              {
                params: { id },
                body: {
                  name,
                  startsOn,
                  branchIds,
                  prices: lines.map((l) => ({ menuItemId: l.menuItemId, priceFils: l.priceFils ?? 0 })),
                },
              },
              failed,
            )
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('head.change_name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('head.starts')}
          type="date"
          value={startsOn}
          onChange={(e) => setStartsOn(e.target.value)}
        />
        <BranchPicker value={branchIds} onChange={setBranchIds} groups={groups.data ?? []} />
        {lines.map((l) => (
          <div key={l.key} className="grid gap-2 sm:grid-cols-2">
            <ItemPicker
              label={t('head.dish')}
              value={l.menuItemId}
              onChange={(menuItemId) => change(l.key, { menuItemId })}
            />
            <MoneyField
              label={t('head.new_price')}
              value={l.priceFils}
              onChange={(priceFils) => change(l.key, { priceFils })}
            />
          </div>
        ))}
        <Button variant="secondary" onClick={() => setLines((all) => [...all, blank()])}>
          {t('head.add_dish')}
        </Button>
      </div>
    </Dialog>
  )
}
