import { insightsApi, REPORT_KINDS, type ReportScheduleInput } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, QueryView, SelectField, useToast } from '@/shared/ui'

const EVERY = ['day', 'week', 'month'] as const

/** Reports that arrive by themselves, as Excel by email with a link into the app. */
export function Schedules() {
  const t = useT('insights')
  const query = useApi(insightsApi.schedules)
  return (
    <section className="mt-8 rounded-card border border-line bg-surface p-4 lg:max-w-3xl">
      <h2 className="font-semibold">{t('schedules.title')}</h2>
      <p className="mt-1 mb-3 text-sm text-ink-soft">{t('schedules.intro')}</p>
      <QueryView query={query}>{(data) => <List {...data} />}</QueryView>
    </section>
  )
}

type Data = NonNullable<ReturnType<typeof useApi<typeof insightsApi.schedules>>['data']>

function List({ schedules, people }: Data) {
  const t = useT('insights')
  const localName = useLocalName()
  const { me } = useSession()
  const toast = useToast()
  const [draft, setDraft] = useState<ReportScheduleInput>({
    report: 'days',
    branchId: null,
    compare: 'none',
    every: 'week',
    userIds: [me.user.id],
  })
  const save = useAction(insightsApi.saveSchedule, {
    refreshes: [insightsApi.schedules],
    onDone: () => toast('done', t('schedules.saved')),
  })
  const remove = useAction(insightsApi.removeSchedule, { refreshes: [insightsApi.schedules] })
  const names = (ids: string[]) =>
    ids
      .map((id) => people.find((p) => p.id === id))
      .flatMap((p) => (p ? [localName(p)] : []))
      .join(', ')
  return (
    <div className="grid gap-4">
      {schedules.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('schedules.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {schedules.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line p-3"
            >
              <span>
                <span className="font-medium">{t(`report.${s.report}`)}</span>{' '}
                <span className="text-ink-soft">
                  {t(`schedules.${s.every}`)} · {names(s.userIds)}
                </span>
              </span>
              <Button variant="quiet" size="sm" onClick={() => remove.mutate({ params: { id: s.id } })}>
                {t('schedules.stop')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="grid gap-3 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ params: { id: crypto.randomUUID() }, body: draft })
        }}
      >
        <div className="flex flex-wrap gap-3">
          <div className="w-64">
            <SelectField
              label={t('reports.choose')}
              value={draft.report}
              onChange={(e) =>
                setDraft({ ...draft, report: e.target.value as ReportScheduleInput['report'] })
              }
              options={REPORT_KINDS.filter((k) => k !== 'custom').map((k) => ({
                value: k,
                label: t(`report.${k}`),
              }))}
            />
          </div>
          <div className="w-52">
            <SelectField
              label={t('schedules.how_often')}
              value={draft.every}
              onChange={(e) => setDraft({ ...draft, every: e.target.value as ReportScheduleInput['every'] })}
              options={EVERY.map((v) => ({ value: v, label: t(`schedules.${v}`) }))}
            />
          </div>
          {me.branches.length > 1 && (
            <div className="w-52">
              <SelectField
                label={t('common:branch')}
                value={draft.branchId ?? ''}
                onChange={(e) => setDraft({ ...draft, branchId: e.target.value || null })}
                options={[
                  { value: '', label: t('filter.all_branches') },
                  ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
                ]}
              />
            </div>
          )}
        </div>
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium">{t('schedules.to')}</legend>
          {people.map((p) => (
            <CheckboxField
              key={p.id}
              label={localName(p)}
              checked={draft.userIds.includes(p.id)}
              onChange={(on) =>
                setDraft({
                  ...draft,
                  userIds: on ? [...draft.userIds, p.id] : draft.userIds.filter((id) => id !== p.id),
                })
              }
            />
          ))}
        </fieldset>
        <div>
          <Button
            type="submit"
            variant="secondary"
            busy={save.isPending}
            disabled={draft.userIds.length === 0}
          >
            {t('schedules.add')}
          </Button>
        </div>
      </form>
    </div>
  )
}
