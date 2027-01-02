import { insightsApi, TOWN_KINDS, type TownEvent, TownEventInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { call, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import { tradingDay } from '@/shared/lib/trading-day'
import {
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  ImportDialog,
  QueryView,
  SelectField,
  TextField,
  useToast,
} from '@/shared/ui'

/** Matches, concerts, holidays: written down or brought in from a sheet, with what they did before. */
export function TownView() {
  const t = useT('insights')
  const { can, canForAll } = useSession()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const query = useApi(insightsApi.townEvents, { query: {} })
  const buttons = (
    <div className="flex flex-wrap gap-2" data-no-print>
      {can('insights.plan') && <Button onClick={() => setAdding(true)}>{t('town.add')}</Button>}
      {canForAll('insights.plan') && (
        <Button variant="secondary" onClick={() => setImporting(true)}>
          {t('town.import')}
        </Button>
      )}
    </div>
  )
  return (
    <div className="grid gap-3 lg:max-w-3xl">
      <QueryView query={query}>
        {(events) =>
          events.length === 0 ? (
            <EmptyState title={t('town.empty')} body={t('town.empty_body')} action={buttons} />
          ) : (
            <>
              {buttons}
              <List events={events} />
            </>
          )
        }
      </QueryView>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {importing && (
        <ImportDialog
          title={t('town.import')}
          hint={t('town.import_hint')}
          fields={[
            {
              key: 'title',
              label: t('town.name'),
              required: true,
              guesses: ['name', 'event', 'title', 'الاسم'],
            },
            {
              key: 'from',
              label: t('town.from'),
              required: true,
              guesses: ['date', 'from', 'start', 'التاريخ'],
            },
            { key: 'to', label: t('town.to'), guesses: ['to', 'end', 'until', 'إلى'] },
            { key: 'kind', label: t('town.kind_label'), guesses: ['kind', 'type', 'النوع'] },
          ]}
          onClose={() => setImporting(false)}
          onImport={async (rows) => {
            const result = await call(insightsApi.importTownEvents, { body: { rows: rows as never } })
            toast('done', t('town.imported', { count: result.saved }))
            setImporting(false)
            await query.refetch()
          }}
        />
      )}
    </div>
  )
}

function List({ events }: { events: TownEvent[] }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { me, can } = useSession()
  const today = tradingDay()
  const remove = useAction(insightsApi.removeTownEvent, { refreshes: [insightsApi.townEvents] })
  const dates = (e: TownEvent) =>
    e.from === e.to
      ? format.date(e.from)
      : t('trials.dates', { from: format.date(e.from), to: format.date(e.to) })
  const did = (e: TownEvent) => {
    if (!e.effect) return e.to < today ? t('town.did_unknown') : t('town.will_unknown')
    const values = { percent: format.percent(Math.abs(e.effect.liftBp)), count: e.effect.days }
    const way = e.effect.liftBp < 0 ? 'less' : 'more'
    return e.to < today
      ? t(`town.did_${way}`, values)
      : t(e.effect.from === 'same' ? `town.will_${way}` : `town.kind_${way}`, values)
  }
  return (
    <>
      <ExportButton
        fileName="town"
        rows={events}
        columns={[
          { header: t('town.name'), value: (e) => e.title },
          { header: t('town.kind_label'), value: (e) => t(`town.kind.${e.kind}`) },
          { header: t('town.from'), value: (e) => e.from, kind: 'date' },
          { header: t('town.to'), value: (e) => e.to, kind: 'date' },
        ]}
      />
      <ul className="grid gap-2">
        {events.map((e) => {
          const branch = me.branches.find((b) => b.id === e.branchId)
          return (
            <li key={e.id} className="grid gap-1 rounded-card border border-line bg-surface p-4">
              <h2 className="font-semibold">
                <bdi>{e.title}</bdi>
              </h2>
              <p className="text-sm text-ink-soft">
                {t(`town.kind.${e.kind}`)} · {dates(e)}
                {me.branches.length > 1 && branch && ` · ${localName(branch)}`}
              </p>
              <p>{did(e)}</p>
              {can('insights.plan') && e.to >= today && (
                <div>
                  <Button
                    variant="quiet"
                    busy={remove.isPending}
                    onClick={() => remove.mutate({ params: { id: e.id } })}
                  >
                    {t('changes.remove')}
                  </Button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const t = useT('insights')
  const localName = useLocalName()
  const { me } = useSession()
  const [id] = useState(() => newId(Date.now()))
  const form = useZodForm(TownEventInput, 'insights', {
    kind: 'match',
    title: '',
    from: tradingDay(),
    to: tradingDay(),
    branchId: null,
  })
  const save = useAction(insightsApi.saveTownEvent, { refreshes: [insightsApi.townEvents], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('town.add')}
      footer={
        <Button type="submit" form="town" busy={save.isPending}>
          {t('town.save')}
        </Button>
      }
    >
      <form
        id="town"
        className="grid gap-4"
        onSubmit={form.handleSubmit((body) => save.mutate({ params: { id }, body }))}
      >
        <TextField
          label={t('town.name')}
          hint={t('town.name_hint')}
          error={form.formState.errors.title?.message}
          {...form.register('title')}
        />
        <SelectField
          label={t('town.kind_label')}
          {...form.register('kind')}
          options={TOWN_KINDS.map((k) => ({ value: k, label: t(`town.kind.${k}`) }))}
        />
        <TextField type="date" label={t('town.from')} {...form.register('from')} />
        <TextField type="date" label={t('town.to')} {...form.register('to')} />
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
