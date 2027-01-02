import { type Contest, type ContestInput, catalogApi, insightsApi } from '@mubinflow/contracts'
import { businessDay, newId } from '@mubinflow/core'
import { Plus, Trophy } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Contests the manager runs on what the staff really sold. */
export default function ContestsPage() {
  const t = useT('insights')
  const query = useApi(insightsApi.contests, { live: ['insights', 'reports'] })
  const [editing, setEditing] = useState<Contest | 'new' | null>(null)
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('contest.add')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('contest.title')}
        intro={t('contest.intro')}
        actions={
          <>
            {add}
            <PrintButton />
          </>
        }
      />
      <QueryView query={query}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('contest.none')} body={t('contest.none_hint')} action={add} />
          ) : (
            <div className="grid gap-4 lg:max-w-3xl">
              {list.map((contest) => (
                <One key={contest.id} contest={contest} onEdit={() => setEditing(contest)} />
              ))}
            </div>
          )
        }
      </QueryView>
      {editing && <Edit contest={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function One({ contest, onEdit }: { contest: Contest; onEdit: () => void }) {
  const t = useT('insights')
  const format = useFormat()
  const local = useLocalName()
  const remove = useAction(insightsApi.removeContest, { refreshes: [insightsApi.contests] })
  const score = (value: number) =>
    contest.metric === 'sales' ? format.money(value) : t('contest.portions', { count: format.number(value) })
  return (
    <Card>
      <section aria-label={contest.name} className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">
            <bdi>{contest.name}</bdi>
          </h2>
          <Badge tone={contest.state === 'running' ? 'good' : 'neutral'}>
            {t(`contest.state.${contest.state}`)}
          </Badge>
        </div>
        <p className="text-sm text-ink-soft">
          {t('contest.dates', { from: format.date(contest.startsOn), to: format.date(contest.endsOn) })} ·{' '}
          {t(`contest.metric.${contest.metric}`)}
        </p>
        <p className="flex items-center gap-2 font-medium">
          <Trophy className="size-4" aria-hidden /> <bdi>{contest.prize}</bdi>
        </p>
        {contest.standings.length === 0 ? (
          <p className="text-ink-soft">{t('contest.no_sales')}</p>
        ) : (
          <ol className="grid gap-1">
            {contest.standings.map((s) => (
              <li key={s.userId} className="flex justify-between gap-4">
                <span>
                  {s.place}. <bdi>{local(s)}</bdi>
                </span>
                <span className="num">{score(s.score)}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="flex gap-2 print:hidden">
          <Button variant="secondary" size="sm" onClick={onEdit}>
            {t('contest.edit')}
          </Button>
          <Button
            variant="quiet"
            size="sm"
            busy={remove.isPending}
            onClick={() => remove.mutate({ params: { id: contest.id } })}
          >
            {t('common:delete')}
          </Button>
        </div>
      </section>
    </Card>
  )
}

function Edit({ contest, onClose }: { contest: Contest | null; onClose: () => void }) {
  const t = useT('insights')
  const toast = useToast()
  const errorText = useErrorText('insights')
  const local = useLocalName()
  const { branch } = useSession()
  const items = useApi(catalogApi.itemIndex)
  const [id] = useState(() => contest?.id ?? newId())
  const today = businessDay(new Date(), branch.closingHour)
  const [form, setForm] = useState<ContestInput>({
    name: contest?.name ?? '',
    prize: contest?.prize ?? '',
    metric: contest?.metric ?? 'sales',
    itemIds: contest?.itemIds ?? [],
    startsOn: contest?.startsOn ?? today,
    endsOn: contest?.endsOn ?? today,
  })
  const set = (change: Partial<ContestInput>) => setForm((f) => ({ ...f, ...change }))
  const save = useAction(insightsApi.saveContest, { refreshes: [insightsApi.contests], onDone: onClose })
  // Alcohol is never offered: a contest must not push it.
  const dishes = (items.data ?? []).filter((i) => i.status === 'active' && !i.containsAlcohol)
  const chosen = new Set(form.itemIds)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(contest ? 'contest.edit' : 'contest.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!form.name.trim() || !form.prize.trim()}
          onClick={() =>
            save.mutate({ params: { id }, body: form }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t('contest.name')}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <TextField
          label={t('contest.prize')}
          value={form.prize}
          onChange={(e) => set({ prize: e.target.value })}
        />
        <SelectField
          label={t('contest.counts')}
          value={form.metric}
          onChange={(e) => set({ metric: e.target.value as ContestInput['metric'] })}
          options={(['sales', 'dishes'] as const).map((v) => ({ value: v, label: t(`contest.metric.${v}`) }))}
        />
        {form.metric === 'dishes' && (
          <fieldset className="grid max-h-56 gap-1 overflow-y-auto">
            <legend className="font-medium">{t('contest.dishes')}</legend>
            {dishes.map((dish) => (
              <CheckboxField
                key={dish.id}
                label={local(dish)}
                checked={chosen.has(dish.id)}
                onChange={(on) =>
                  set({
                    itemIds: on ? [...chosen, dish.id] : [...chosen].filter((x) => x !== dish.id),
                  })
                }
              />
            ))}
          </fieldset>
        )}
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('contest.from')}
            type="date"
            value={form.startsOn}
            onChange={(e) => set({ startsOn: e.target.value })}
          />
          <TextField
            label={t('contest.to')}
            type="date"
            value={form.endsOn}
            onChange={(e) => set({ endsOn: e.target.value })}
          />
        </div>
        <p className="text-sm text-ink-soft">{t('contest.no_alcohol')}</p>
      </div>
    </Dialog>
  )
}
