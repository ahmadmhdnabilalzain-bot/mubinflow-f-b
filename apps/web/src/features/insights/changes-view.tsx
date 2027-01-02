import { CHANGE_NOTE_KINDS, ChangeNoteInput, type ChangeReview, insightsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import { tradingDay } from '@/shared/lib/trading-day'
import { Badge, Button, Dialog, EmptyState, QueryView, SelectField, TextField } from '@/shared/ui'

/** What was changed, and what the figures did in the four weeks after it. */
export function ChangesView() {
  const t = useT('insights')
  const { can } = useSession()
  const [noting, setNoting] = useState(false)
  const query = useApi(insightsApi.changes, { query: {}, live: ['tax'] })
  const note = can('insights.plan') ? (
    <Button onClick={() => setNoting(true)}>{t('changes.add')}</Button>
  ) : undefined
  return (
    <div className="grid gap-3 lg:max-w-3xl">
      <QueryView query={query}>
        {(changes) =>
          changes.length === 0 ? (
            <EmptyState title={t('changes.empty')} body={t('changes.empty_body')} action={note} />
          ) : (
            <>
              <div>{note}</div>
              {changes.map((c) => (
                <Change key={c.id} change={c} />
              ))}
            </>
          )
        }
      </QueryView>
      {noting && <NoteDialog onClose={() => setNoting(false)} />}
    </div>
  )
}

function Change({ change }: { change: ChangeReview }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { me, can } = useSession()
  const remove = useAction(insightsApi.removeChange, { refreshes: [insightsApi.changes] })
  const name = localName(change)
  const branch = me.branches.find((b) => b.id === change.branchId)
  const money = (fils: number | null) => format.money(fils ?? 0)
  const heading =
    change.kind === 'price'
      ? t('changes.price', { name, from: money(change.fromFils), to: money(change.toFils) })
      : change.kind === 'prices'
        ? t('changes.prices', { count: change.count })
        : change.kind === 'joined' || change.kind === 'left'
          ? t(`changes.${change.kind}`, { name })
          : name
  const { result } = change
  return (
    <section className="grid gap-2 rounded-card border border-line bg-surface p-4" aria-label={heading}>
      <h2 className="font-semibold">{heading}</h2>
      <p className="text-sm text-ink-soft">
        {format.date(change.day)}
        {me.branches.length > 1 && ` · ${branch ? localName(branch) : t('filter.all_branches')}`}
      </p>
      {!result ? (
        <p>{t('changes.waiting', { date: format.date(change.judgedOn) })}</p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <Badge tone={result.verdict === 'up' ? 'good' : result.verdict === 'down' ? 'warn' : 'neutral'}>
              {t(`changes.verdict.${result.verdict}`)}
            </Badge>
            {result.verdict !== 'unclear' && result.changeBp !== null && (
              <bdi className="num">{format.percent(result.changeBp)}</bdi>
            )}
          </p>
          {result.because && <p>{t(`changes.because.${result.because}`)}</p>}
          <p>
            {t(`changes.measure.${result.measure}`, {
              before: money(result.beforePerDayFils),
              after: money(result.afterPerDayFils),
            })}
          </p>
          {result.beforeQty !== null && (
            <p>
              {t('changes.portions', {
                before: format.number(result.beforeQty / 1_000),
                after: format.number((result.afterQty ?? 0) / 1_000),
              })}
            </p>
          )}
          <p className="text-sm text-ink-soft">
            {result.against === 'nothing'
              ? t('changes.alone')
              : t(`changes.against.${result.against}`, { percent: format.percent(result.againstBp) })}
            {result.others > 0 && ` ${t('changes.others', { count: result.others })}`}
          </p>
        </>
      )}
      {change.noteId && can('insights.plan') && (
        <div>
          <Button
            variant="quiet"
            busy={remove.isPending}
            onClick={() => remove.mutate({ params: { id: change.noteId as string } })}
          >
            {t('changes.remove')}
          </Button>
        </div>
      )}
    </section>
  )
}

function NoteDialog({ onClose }: { onClose: () => void }) {
  const t = useT('insights')
  const localName = useLocalName()
  const { me } = useSession()
  const [id] = useState(() => newId(Date.now()))
  const form = useZodForm(ChangeNoteInput, 'insights', {
    kind: 'hours',
    title: '',
    day: tradingDay(),
    branchId: null,
  })
  const save = useAction(insightsApi.noteChange, { refreshes: [insightsApi.changes], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('changes.add')}
      footer={
        <Button type="submit" form="change" busy={save.isPending}>
          {t('changes.save')}
        </Button>
      }
    >
      <form
        id="change"
        className="grid gap-4"
        onSubmit={form.handleSubmit((body) => save.mutate({ params: { id }, body }))}
      >
        <TextField
          label={t('changes.what')}
          hint={t('changes.what_hint')}
          error={form.formState.errors.title?.message}
          {...form.register('title')}
        />
        <SelectField
          label={t('changes.kind_label')}
          {...form.register('kind')}
          options={CHANGE_NOTE_KINDS.map((k) => ({ value: k, label: t(`changes.kind.${k}`) }))}
        />
        <TextField type="date" label={t('changes.day')} max={tradingDay()} {...form.register('day')} />
        {me.branches.length > 1 && (
          <SelectField
            label={t('common:branch')}
            {...form.register('branchId', { setValueAs: (v) => v || null })}
            options={[
              { value: '', label: t('filter.all_branches') },
              ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
            ]}
          />
        )}
      </form>
    </Dialog>
  )
}
