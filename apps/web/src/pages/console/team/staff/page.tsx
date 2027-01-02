import { peopleApi, type Staff, type TeamOverview } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Upload } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { StaffFilesInCloud, today } from '@/features/people/common'
import { StaffImport } from '@/features/people/staff-import'
import { StaffPanel } from '@/features/people/staff-panel'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExportButton,
  PageHeader,
  QueryView,
  Stat,
  Table,
} from '@/shared/ui'

export default function StaffPage() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const { me, can } = useSession()
  const staff = useApi(peopleApi.listStaff, { live: ['people'] })
  const overview = useApi(peopleApi.overview, { live: ['people', 'people.leave', 'people.attendance'] })
  const [importing, setImporting] = useState(false)
  const [open, setOpen] = useState<{ id: string; isNew: boolean } | null>(null)
  const branchName = (id: string | null) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? localName(branch) : t('staff.headOffice')
  }
  // Staff files are kept in the cloud. A venue only reads them.
  const atVenue = useVenueLink() !== null
  const editable = can('people.manage_staff') && !atVenue
  const add = editable && (
    <Button
      icon={<Plus className="size-4" aria-hidden />}
      onClick={() => setOpen({ id: newId(), isNew: true })}
    >
      {t('staff.add')}
    </Button>
  )
  const expiry = (s: Staff) => {
    if (s.endDate && s.endDate < today())
      return <Badge>{t('staff.left', { date: format.date(s.endDate) })}</Badge>
    if (!s.nextExpiry) return null
    const soon = s.nextExpiry.on <= today()
    return (
      <span className={soon ? 'font-medium text-warn' : undefined}>
        {t(`doc.${s.nextExpiry.kind}`)} · {format.date(s.nextExpiry.on)}
      </span>
    )
  }
  return (
    <>
      <PageHeader
        title={t('staff.title')}
        intro={t('staff.intro')}
        actions={
          <>
            <ExportButton
              fileName="staff"
              rows={staff.data ?? []}
              columns={[
                { header: t('staff.name'), value: (s) => s.name },
                { header: t('staff.nameAr'), value: (s) => s.nameAr },
                { header: t('staff.job'), value: (s) => t(`job.${s.job}`) },
                { header: t('staff.home'), value: (s) => branchName(s.homeBranchId) },
                { header: t('staff.start'), kind: 'date', value: (s) => s.startDate },
                { header: t('staff.phone'), value: (s) => s.phone },
              ]}
            />
            {editable && (
              <Button
                variant="secondary"
                icon={<Upload className="size-4" aria-hidden />}
                onClick={() => setImporting(true)}
              >
                {t('staff.import')}
              </Button>
            )}
            {add}
          </>
        }
      />
      <StaffFilesInCloud path="team/staff" />
      {overview.data && overview.data.headcount > 0 && <Overview data={overview.data} />}
      <QueryView query={staff}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('staff.empty')} body={t('staff.emptyBody')} action={add} />
          ) : (
            <Table
              caption={t('staff.title')}
              rows={rows}
              rowKey={(s) => s.id}
              onOpen={(s) => setOpen({ id: s.id, isNew: false })}
              columns={[
                { key: 'name', header: t('staff.name'), cell: localName },
                { key: 'job', header: t('staff.job'), cell: (s) => t(`job.${s.job}`) },
                {
                  key: 'branch',
                  header: t('staff.home'),
                  cell: (s) => branchName(s.homeBranchId),
                  optional: true,
                },
                {
                  key: 'start',
                  header: t('staff.start'),
                  cell: (s) => format.date(s.startDate),
                  optional: true,
                },
                { key: 'expiry', header: t('staff.nextExpiry'), cell: expiry },
              ]}
            />
          )
        }
      </QueryView>
      {importing && <StaffImport onClose={() => setImporting(false)} />}
      {open && (
        <StaffPanel
          key={open.id}
          id={open.id}
          isNew={open.isNew}
          onSaved={() => setOpen({ ...open, isNew: false })}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

/** What needs a decision today, before the list. */
function Overview({ data }: { data: TeamOverview }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const waiting = data.leaveWaiting + data.correctionsWaiting
  return (
    <div className="mb-6 grid items-start gap-4 md:grid-cols-3">
      <div className="grid content-start gap-4">
        <Stat label={t('staff.headcount')} value={format.number(data.headcount)} />
        {data.emiratisRule !== 'none' && (
          <Stat
            label={t('staff.emiratis')}
            value={format.number(data.emiratis)}
            note={
              <>
                {data.emiratisNeeded !== null && (
                  <strong>{t('staff.emiratisNeeded', { count: data.emiratisNeeded })}. </strong>
                )}
                {t(data.emiratisRule === 'small' ? 'staff.emiratisSmall' : 'staff.emiratisLarge')}
                {data.emiratisAskSector && (
                  <span className="mt-1 block font-medium text-warn">{t('staff.emiratisSector')}</span>
                )}
              </>
            }
          />
        )}
      </div>
      {data.establishments.some((e) => e.rule !== 'none') && (
        <Card title={t('staff.establishments')}>
          <ul className="grid gap-2">
            {data.establishments.map((e) => (
              <li key={e.id}>
                <strong>{localName(e)}</strong>
                <span className="block text-sm">
                  {t('staff.establishment_counts', { staff: e.headcount, emiratis: e.emiratis })}
                  {e.needed !== null && ` · ${t('staff.emiratisNeeded', { count: e.needed })}`}
                </span>
                {e.fineFils > 0 && (
                  <span className="block text-sm font-medium text-danger">
                    {t(e.finePer === 'month' ? 'staff.fine_month' : 'staff.fine_year', {
                      count: e.shortfall,
                      amount: format.money(e.fineFils),
                    })}
                  </span>
                )}
                {e.publishedFor !== null && (
                  <span className="block text-xs text-ink-soft">
                    {t('staff.published_for', { year: String(e.publishedFor) })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={t('staff.waiting')}>
        {waiting === 0 ? (
          <p className="text-ink-soft">{t('staff.nothing')}</p>
        ) : (
          <ul className="grid gap-2">
            {data.leaveWaiting > 0 && (
              <li>
                <Link className="font-medium text-brand underline underline-offset-4" to="/team/leave">
                  {t('staff.leaveWaiting', { count: data.leaveWaiting })}
                </Link>
              </li>
            )}
            {data.correctionsWaiting > 0 && (
              <li>
                <Link className="font-medium text-brand underline underline-offset-4" to="/team/attendance">
                  {t('staff.correctionsWaiting', { count: data.correctionsWaiting })}
                </Link>
              </li>
            )}
          </ul>
        )}
      </Card>
      <Card title={t('staff.expiring')}>
        {data.expiring.length === 0 ? (
          <p className="text-ink-soft">{t('staff.nothing')}</p>
        ) : (
          <ul className="grid gap-2.5">
            {data.expiring.map((e) => (
              <li key={`${e.staffId}${e.kind}`}>
                <span className="font-medium">{localName(e)}</span> · {t(`doc.${e.kind}`)}
                <span className="block text-sm text-warn">
                  {t(e.daysLeft < 0 ? 'staff.expired' : 'staff.expiresOn', {
                    date: format.date(e.expiresOn),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
