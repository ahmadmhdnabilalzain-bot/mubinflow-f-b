import { guestsApi, READY_SEGMENTS, type ReadySegment } from '@mubinflow/contracts'
import { Copy, Download, Plus, QrCode, Upload } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { GuestForm } from '@/features/guests/guest-form'
import { ImportDialog } from '@/features/guests/import-dialog'
import { MergeDialog } from '@/features/guests/merge-dialog'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { saveSheet } from '@/shared/lib/spreadsheet'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Sort = 'recent' | 'name' | 'spend' | 'visits'

export default function GuestsPage() {
  const t = useT('guests')
  const format = useFormat()
  const navigate = useNavigate()
  const { can } = useSession()
  const [params, setParams] = useSearchParams()
  const segment = (params.get('group') ?? 'all') as ReadySegment
  const [q, setQ] = useState('')
  const typed = useDeferredValue(q.trim())
  const [sort, setSort] = useState<Sort>('recent')
  const [cursors, setCursors] = useState<string[]>([])
  const [dialog, setDialog] = useState<'add' | 'import' | 'duplicates' | 'signup' | null>(null)
  const cursor = cursors.at(-1)
  const guests = useApi(guestsApi.list, {
    query: { q: typed || undefined, segment, sort, ...(cursor ? { cursor } : {}) },
    live: ['guests'],
    keepPrevious: true,
  })
  const plus = <Plus className="size-4" aria-hidden />
  const add = can('guests.edit') && (
    <Button icon={plus} onClick={() => setDialog('add')}>
      {t('list.add')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('list.title')}
        intro={t('list.intro')}
        actions={
          <>
            {add}
            {can('guests.import') && (
              <Button
                variant="secondary"
                icon={<Upload className="size-4" aria-hidden />}
                onClick={() => setDialog('import')}
              >
                {t('list.import')}
              </Button>
            )}
            {can('guests.export') && <ExportAll />}
            <PrintButton />
            <Button
              variant="secondary"
              icon={<QrCode className="size-4" aria-hidden />}
              onClick={() => setDialog('signup')}
            >
              {t('list.signup_code')}
            </Button>
            {can('guests.privacy') && (
              <Button
                variant="secondary"
                icon={<Copy className="size-4" aria-hidden />}
                onClick={() => setDialog('duplicates')}
              >
                {t('list.duplicates')}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_14rem_14rem] print:hidden">
        <TextField
          label={t('list.search')}
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setCursors([])
          }}
        />
        <SelectField
          label={t('list.group')}
          value={segment}
          onChange={(e) => {
            setParams(e.target.value === 'all' ? {} : { group: e.target.value })
            setCursors([])
          }}
          options={READY_SEGMENTS.map((key) => ({ value: key, label: t(`segment.${key}`) }))}
        />
        <SelectField
          label={t('list.sort')}
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as Sort)
            setCursors([])
          }}
          options={(['recent', 'name', 'spend', 'visits'] as const).map((key) => ({
            value: key,
            label: t(`list.sort.${key}`),
          }))}
        />
      </div>
      <QueryView query={guests}>
        {({ items, nextCursor, total }) =>
          items.length === 0 ? (
            typed || segment !== 'all' ? (
              <EmptyState title={t('list.nobody')} />
            ) : (
              <EmptyState title={t('list.empty')} body={t('list.empty_body')} action={add || undefined} />
            )
          ) : (
            <div className="grid gap-3">
              <p className="text-sm text-ink-soft" role="status">
                {t('list.count', { count: total })}
              </p>
              <Table
                caption={t('list.title')}
                rows={items}
                rowKey={(g) => g.id}
                onOpen={(g) => navigate(`/guests/${g.id}`)}
                columns={[
                  {
                    key: 'name',
                    header: t('col.name'),
                    cell: (g) => (
                      <span className="flex flex-wrap items-center gap-2">
                        {g.name}
                        {g.vip && <Badge tone="info">{t('badge.vip')}</Badge>}
                        {g.blocked && <Badge tone="danger">{t('badge.blocked')}</Badge>}
                        {g.slipping && <Badge tone="warn">{t('badge.missing')}</Badge>}
                      </span>
                    ),
                  },
                  {
                    key: 'number',
                    header: t('col.number'),
                    cell: (g) => <span className="num">{g.regularNumber}</span>,
                  },
                  {
                    key: 'phone',
                    header: t('col.phone'),
                    optional: true,
                    cell: (g) => (
                      <bdi dir="ltr" className="num">
                        {g.phone}
                      </bdi>
                    ),
                  },
                  {
                    key: 'visits',
                    header: t('col.visits'),
                    align: 'end',
                    optional: true,
                    cell: (g) => g.visits,
                  },
                  {
                    key: 'last',
                    header: t('col.last'),
                    cell: (g) => (g.lastVisit ? format.date(g.lastVisit) : t('never')),
                  },
                  {
                    key: 'monthly',
                    header: t('col.monthly'),
                    align: 'end',
                    optional: true,
                    cell: (g) => format.money(g.monthlyFils),
                  },
                ]}
              />
              {(cursors.length > 0 || nextCursor) && (
                <div className="flex justify-center gap-2 print:hidden">
                  <Button
                    variant="secondary"
                    disabled={cursors.length === 0}
                    onClick={() => setCursors((c) => c.slice(0, -1))}
                  >
                    {t('common:back')}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!nextCursor}
                    onClick={() => nextCursor && setCursors((c) => [...c, nextCursor])}
                  >
                    {t('common:next')}
                  </Button>
                </div>
              )}
            </div>
          )
        }
      </QueryView>
      {dialog === 'add' && (
        <GuestForm
          guest={null}
          onClose={() => setDialog(null)}
          onSaved={(g) => navigate(`/guests/${g.id}`)}
        />
      )}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog === 'duplicates' && <Duplicates onClose={() => setDialog(null)} />}
      {dialog === 'signup' && <SignUp onClose={() => setDialog(null)} />}
    </>
  )
}

/** The whole list, not just the page on screen. The server logs who took it. */
function ExportAll() {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const toast = useToast()
  const take = useAction(guestsApi.exportList)
  const run = async () => {
    try {
      const rows = await take.mutateAsync({})
      await saveSheet(
        t('export.file'),
        [
          { header: t('export.col.number'), value: (r: (typeof rows)[number]) => r.regularNumber, width: 12 },
          { header: t('col.name'), value: (r) => r.name },
          { header: t('export.col.phones'), value: (r) => r.phones },
          { header: t('form.email'), value: (r) => r.email },
          { header: t('export.col.birthday'), value: (r) => r.birthday, width: 12 },
          { header: t('export.col.language'), value: (r) => r.language, width: 10 },
          { header: t('export.col.tags'), value: (r) => r.tags },
          { header: t('export.col.company'), value: (r) => r.companyName },
          { header: t('export.col.note'), value: (r) => r.note },
          { header: t('export.col.marketing'), value: (r) => r.marketing },
          { header: t('col.visits'), kind: 'number', value: (r) => r.visits },
          { header: t('col.last'), kind: 'date', value: (r) => r.lastVisit },
          { header: t('export.col.total'), kind: 'money', value: (r) => r.totalFils },
          { header: t('col.monthly'), kind: 'money', value: (r) => r.monthlyFils },
        ],
        rows,
      )
    } catch (error) {
      toast('error', errorText(error))
    }
  }
  return (
    <Button
      variant="secondary"
      busy={take.isPending}
      icon={<Download className="size-4" aria-hidden />}
      onClick={() => void run()}
    >
      {t('common:export')}
    </Button>
  )
}

function Duplicates({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const found = useApi(guestsApi.duplicates)
  const [pair, setPair] = useState<{ keep: string; other: string } | null>(null)
  return (
    <Dialog open kind="panel" onClose={onClose} title={t('duplicates.title')}>
      <QueryView query={found}>
        {(groups) =>
          groups.length === 0 ? (
            <EmptyState title={t('duplicates.none')} />
          ) : (
            <ul className="grid gap-3">
              {groups.map(({ reason, guests }) => (
                <li key={guests.map((g) => g.id).join()} className="rounded-card border border-line p-3">
                  <p className="text-sm text-ink-soft">{t(`duplicates.${reason}`)}</p>
                  {guests.map((g) => (
                    <p key={g.id}>
                      <Link to={`/guests/${g.id}`} className="font-medium underline">
                        {g.name}
                      </Link>{' '}
                      <bdi dir="ltr" className="num text-sm">
                        {g.phone}
                      </bdi>
                    </p>
                  ))}
                  <Button
                    variant="secondary"
                    onClick={() =>
                      guests[0] && guests[1] && setPair({ keep: guests[0].id, other: guests[1].id })
                    }
                  >
                    {t('duplicates.merge')}
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
      {pair && (
        <MergeDialog keep={pair.keep} other={pair.other} onClose={() => setPair(null)} onMerged={() => {}} />
      )}
    </Dialog>
  )
}

function SignUp({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const localName = useLocalName()
  const links = useApi(guestsApi.joinLinks)
  const { me } = useSession()
  return (
    <Dialog open onClose={onClose} title={t('signup.title')} description={t('signup.intro')}>
      <QueryView query={links}>
        {(items) => (
          <ul className="grid gap-2">
            {items.map(({ branchId }) => {
              const branch = me.branches.find((b) => b.id === branchId)
              return (
                branch && (
                  <li key={branchId} className="flex items-center justify-between gap-3">
                    <span className="font-medium">{localName(branch)}</span>
                    <Link
                      to={`/print/guest-cards?branch=${branchId}`}
                      target="_blank"
                      className="text-brand underline underline-offset-4"
                    >
                      {t('signup.print')}
                    </Link>
                  </li>
                )
              )
            })}
          </ul>
        )}
      </QueryView>
    </Dialog>
  )
}
