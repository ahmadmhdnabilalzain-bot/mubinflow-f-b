import { type PromiseEntry, promisesApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  Tabs,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function PromisesPage() {
  const t = useT('guests')
  const format = useFormat()
  const localName = useLocalName()
  const { me } = useSession()
  const [show, setShow] = useState<'open' | 'closed'>('open')
  const list = useApi(promisesApi.list, { query: { show }, live: ['guests'], keepPrevious: true })
  const branchName = (id: string | null) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? localName(branch) : ''
  }
  const content = (
    <QueryView query={list}>
      {(items) =>
        items.length === 0 ? (
          <EmptyState
            title={t(show === 'open' ? 'promise.none_open' : 'promise.none_closed')}
            body={show === 'open' ? t('promise.none_open_body') : undefined}
            action={
              show === 'open' ? <LinkButton to="/guests">{t('promise.choose_guest')}</LinkButton> : undefined
            }
          />
        ) : (
          <ul className="grid gap-3">
            {items.map((p) => (
              <One key={p.id} entry={p} branch={branchName} />
            ))}
          </ul>
        )
      }
    </QueryView>
  )
  return (
    <>
      <PageHeader
        title={t('promise.title')}
        intro={t('promise.intro')}
        actions={
          <>
            <ExportButton
              fileName={t('promise.title')}
              rows={list.data ?? []}
              columns={[
                { header: t('col.name'), value: (p) => p.guestName },
                { header: t('promise.what'), value: (p) => p.what, width: 40 },
                { header: t('promise.made_on'), kind: 'date', value: (p) => p.madeAt },
                { header: t('promise.by'), value: (p) => p.madeBy },
                { header: t('promise.until'), value: (p) => (p.validUntil ? format.date(p.validUntil) : '') },
                { header: t('promise.state'), value: (p) => t(`promise.state_${p.state}`) },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <Tabs
        value={show}
        onChange={(key) => setShow(key as 'open' | 'closed')}
        tabs={[
          { key: 'open', label: t('promise.open'), content },
          { key: 'closed', label: t('promise.closed'), content },
        ]}
      />
    </>
  )
}

function One({ entry, branch }: { entry: PromiseEntry; branch: (id: string | null) => string }) {
  const t = useT('guests')
  const format = useFormat()
  const { can } = useSession()
  const [withdrawing, setWithdrawing] = useState(false)
  const keep = useAction(promisesApi.keep, { refreshes: [promisesApi.list] })
  const errorText = useErrorText('guests')
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <p className="flex flex-wrap items-center gap-2">
        <Link to={`/guests/${entry.guestId}`} className="font-semibold hover:underline">
          {entry.guestName}
        </Link>
        {entry.state !== 'open' && (
          <Badge tone={entry.state === 'kept' ? 'good' : 'warn'}>{t(`promise.state_${entry.state}`)}</Badge>
        )}
      </p>
      <p className="text-lg">
        <bdi>{entry.what}</bdi>
      </p>
      <p className="text-sm text-ink-soft">
        {t('promise.made_line', {
          name: entry.madeBy,
          day: format.date(entry.madeAt),
          branch: branch(entry.madeAtBranchId),
        })}
        {entry.validUntil && ` · ${t('promise.valid', { day: format.date(entry.validUntil) })}`}
      </p>
      {entry.closedAt && (
        <p className="text-sm">
          {t('promise.closed_line', {
            name: entry.closedBy ?? '',
            day: format.date(entry.closedAt),
            branch: branch(entry.closedAtBranchId),
          })}
          {entry.closedReason && ` · ${entry.closedReason}`}
        </p>
      )}
      {entry.state === 'open' && (
        <div className="flex flex-wrap gap-2 print:hidden">
          {can('guests.find') && (
            <Button busy={keep.isPending} onClick={() => keep.mutate({ params: { id: entry.id } })}>
              {t('promise.keep')}
            </Button>
          )}
          {can('guests.promise') && (
            <Button variant="secondary" onClick={() => setWithdrawing(true)}>
              {t('promise.withdraw')}
            </Button>
          )}
        </div>
      )}
      {keep.error && (
        <p className="text-danger" role="alert">
          {errorText(keep.error)}
        </p>
      )}
      {withdrawing && <Withdraw id={entry.id} onClose={() => setWithdrawing(false)} />}
    </li>
  )
}

function Withdraw({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [reason, setReason] = useState('')
  const send = useAction(promisesApi.withdraw, { refreshes: [promisesApi.list], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('promise.withdraw')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={send.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => send.mutate({ params: { id }, body: { reason } })}
          >
            {t('promise.withdraw')}
          </Button>
        </>
      }
    >
      <TextField label={t('promise.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      {send.error && (
        <p className="text-danger" role="alert">
          {errorText(send.error)}
        </p>
      )}
    </Dialog>
  )
}
