import { type CheckKindKey, complianceApi, type Task, type Today } from '@mubinflow/contracts'
import { ArrowLeft, Check, Clock, FlaskConical, IdCard, Siren, Tag, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { CheckDialog, type CheckTarget } from '@/features/compliance/check-dialog'
import { useDegrees, useText } from '@/features/compliance/common'
import { FryerOil } from '@/features/compliance/fryer-oil'
import { IdCheckDialog } from '@/features/compliance/id-check-dialog'
import { ReportDialog } from '@/features/compliance/report-dialog'
import { SheetsDialog } from '@/features/compliance/sheets-dialog'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Badge, Button, QueryView } from '@/shared/ui'

/** Checks that can be recorded at any moment, not only when they are due. */
const ANY_TIME: CheckKindKey[] = [
  'delivery',
  'cooking',
  'cooling',
  'reheating',
  'hot_holding',
  'fridge',
  'freezer',
  'frying_oil',
  'cleaning',
  'staff_health',
  'allergen',
  'calibration',
  'holding',
  'thawing',
  'water_tank_inspection',
  'dispatch',
]

export default function SafetyPage() {
  const t = useT('compliance')
  const localName = useLocalName()
  const { branch } = useSession()
  const today = useApi(complianceApi.today, { live: ['compliance.checks'] })
  const [target, setTarget] = useState<CheckTarget | null>(null)
  const [dialog, setDialog] = useState<'id' | 'incident' | 'sheets' | null>(null)
  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <Link
          to="/"
          aria-label={t('common:back')}
          className="grid size-14 place-items-center rounded-control hover:bg-sunken"
        >
          <ArrowLeft className="size-6 rtl:rotate-180" aria-hidden />
        </Link>
        <div className="me-auto">
          <h1 className="text-xl font-semibold">{t('checks.title')}</h1>
          <p className="text-ink-soft">{localName(branch)}</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 *:flex-1 sm:w-auto sm:*:flex-none">
          {(branch.alcoholLicensed || branch.shishaLicensed) && (
            <Button
              size="lg"
              variant="secondary"
              icon={<IdCard className="size-5" aria-hidden />}
              onClick={() => setDialog('id')}
            >
              {t('id.title')}
            </Button>
          )}
          <Link
            to="/print/label"
            className="inline-flex min-h-14 items-center justify-center gap-2.5 rounded-control border border-line bg-surface px-5 text-lg font-medium hover:bg-sunken"
          >
            <Tag className="size-5" aria-hidden />
            {t('label.title')}
          </Link>
          <Button
            size="lg"
            variant="secondary"
            icon={<Siren className="size-5" aria-hidden />}
            onClick={() => setDialog('incident')}
          >
            {t('incident.report')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            icon={<FlaskConical className="size-5" aria-hidden />}
            onClick={() => setDialog('sheets')}
          >
            {t('chemicals.sheets')}
          </Button>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-8 p-4">
        <FryerOil
          onCheck={(equipmentId, name) => setTarget({ kind: 'frying_oil', title: name, equipmentId })}
        />
        <QueryView query={today}>{(data) => <Board data={data} onOpen={setTarget} />}</QueryView>
      </main>
      {target && today.data && (
        <CheckDialog target={target} today={today.data} onClose={() => setTarget(null)} />
      )}
      {dialog === 'id' && <IdCheckDialog onClose={() => setDialog(null)} />}
      {dialog === 'sheets' && <SheetsDialog onClose={() => setDialog(null)} />}
      {dialog === 'incident' && <ReportDialog onClose={() => setDialog(null)} />}
    </div>
  )
}

function Board({ data, onOpen }: { data: Today; onOpen: (target: CheckTarget) => void }) {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const degrees = useDegrees()
  const name = (task: Task) => task.equipmentName ?? text(task.title)
  const open = (task: Task) =>
    onOpen({
      kind: task.kind,
      title: name(task),
      planId: task.planId,
      dueAt: task.dueAt ?? undefined,
      equipmentId: task.equipmentId ?? undefined,
    })
  const when = (task: Task) =>
    task.dueAt ? format.time(task.dueAt) : t('checks.due_on', { date: format.date(task.dueOn) })
  const now = data.tasks.filter((x) => x.status === 'due')
  const missed = data.tasks.filter((x) => x.status === 'missed')
  const later = data.tasks.filter((x) => x.status === 'later')
  const done = data.tasks.filter((x) => x.status === 'done' || x.status === 'failed')

  return (
    <>
      {data.receiving && (
        <p className={cx('text-lg', data.receiving.done < data.receiving.expected && 'text-warn')}>
          {t('checks.receiving', { done: data.receiving.done, expected: data.receiving.expected })}
        </p>
      )}
      <Section title={t('checks.now')} empty={t('checks.nothing_now')}>
        {data.rechecks.map((r) => (
          <Tile
            key={r.logId}
            tone="warn"
            icon={<TriangleAlert className="size-6" aria-hidden />}
            title={`${t('checks.check_again')}: ${r.subject ?? text(r.title)}`}
            detail={[
              r.tempTenthC === null ? '' : degrees(r.tempTenthC),
              t('checks.by', { time: format.time(r.dueAt) }),
            ]
              .filter(Boolean)
              .join(' · ')}
            onClick={() =>
              onOpen({
                kind: r.kind,
                title: r.subject ?? text(r.title),
                recheckOf: r.logId,
                equipmentId: r.equipmentId ?? undefined,
                subject: r.subject ?? undefined,
              })
            }
          />
        ))}
        {data.coolings.map((c) => (
          <Tile
            key={c.logId}
            tone="warn"
            icon={<Clock className="size-6" aria-hidden />}
            title={`${t('checks.cooling')}: ${c.food}`}
            detail={t('checks.by', { time: format.time(c.nextBy) })}
            onClick={() =>
              onOpen({ kind: 'cooling', title: c.food, followsId: c.logId, stage: c.next, subject: c.food })
            }
          />
        ))}
        {data.timers.map((timed) => (
          <Tile
            key={timed.logId}
            tone="warn"
            icon={<Clock className="size-6" aria-hidden />}
            title={`${text(data.kinds[timed.kind]?.name ?? { en: '', ar: '' })}: ${timed.food}`}
            detail={t(`timer.by.${timed.kind}`, { time: format.dateTime(timed.discardBy) })}
            onClick={() =>
              onOpen({ kind: timed.kind, title: timed.food, followsId: timed.logId, stage: 'end' })
            }
          />
        ))}
        {now.map((task) => (
          <Tile
            key={`${task.planId}${task.dueAt}`}
            title={name(task)}
            detail={when(task)}
            onClick={() => open(task)}
          />
        ))}
      </Section>

      {missed.length > 0 && (
        <Section title={t('checks.missed')}>
          {missed.map((task) => (
            <Tile
              key={`${task.planId}${task.dueAt}`}
              tone="warn"
              icon={<Badge tone="warn">{t('checks.missed_badge')}</Badge>}
              title={name(task)}
              detail={when(task)}
              // A passed time cannot be filled in afterwards: this records a new reading, stamped now.
              onClick={() =>
                onOpen(
                  task.dueAt
                    ? {
                        kind: task.kind,
                        title: name(task),
                        equipmentId: task.equipmentId ?? undefined,
                        subject: task.equipmentId ? undefined : text(task.title),
                      }
                    : {
                        kind: task.kind,
                        title: name(task),
                        planId: task.planId,
                        equipmentId: task.equipmentId ?? undefined,
                      },
                )
              }
            />
          ))}
        </Section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">{t('checks.record')}</h2>
        <div className="flex flex-wrap gap-2">
          {ANY_TIME.map((kind) => {
            const about = data.kinds[kind]
            return (
              <Button
                key={kind}
                size="lg"
                variant="secondary"
                onClick={() =>
                  about &&
                  onOpen({
                    kind,
                    title: text(about.name),
                    stage: kind === 'cooling' || about.reads === 'timer' ? 'start' : undefined,
                  })
                }
              >
                {about ? text(about.name) : ''}
              </Button>
            )
          })}
        </div>
      </section>

      {later.length > 0 && (
        <Section title={t('checks.later')}>
          {later.map((task) => (
            <Tile key={`${task.planId}${task.dueAt}`} title={name(task)} detail={when(task)} />
          ))}
        </Section>
      )}
      {done.length > 0 && (
        <Section title={t('checks.done')}>
          {done.map((task) => (
            <Tile
              key={`${task.planId}${task.dueAt}`}
              icon={
                task.status === 'done' ? (
                  <Check className="size-6 text-brand" aria-hidden />
                ) : (
                  <TriangleAlert className="size-6 text-warn" aria-hidden />
                )
              }
              title={name(task)}
              detail={`${when(task)} · ${t(`checks.result.${task.status === 'done' ? 'ok' : 'fail'}`)}`}
            />
          ))}
        </Section>
      )}
    </>
  )
}

function Section({
  title,
  empty,
  children,
}: {
  title: string
  empty?: string
  children: ReactNode[] | ReactNode
}) {
  const nothing = Array.isArray(children) && children.flat().length === 0
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {nothing ? (
        <p className="text-ink-soft">{empty}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      )}
    </section>
  )
}

function Tile({
  title,
  detail,
  icon,
  tone,
  onClick,
}: {
  title: string
  detail: string
  icon?: ReactNode
  tone?: 'warn'
  onClick?: () => void
}) {
  const body = (
    <>
      <span className="grid flex-1 text-start">
        <span className="text-lg font-semibold">{title}</span>
        <span className="text-ink-soft">{detail}</span>
      </span>
      {icon}
    </>
  )
  const look = cx(
    'flex min-h-20 items-center gap-3 rounded-card border px-4 py-3',
    tone === 'warn' ? 'border-warn bg-warn-soft' : 'border-line bg-surface',
  )
  return onClick ? (
    <button type="button" className={cx(look, 'hover:border-brand')} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={look}>{body}</div>
  )
}
