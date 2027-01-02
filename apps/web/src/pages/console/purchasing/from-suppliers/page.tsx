import { purchasingApi, type SupplierSubmission } from '@mubinflow/contracts'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, EmptyState, PageHeader, QueryView, TextField, useErrorText } from '@/shared/ui'

/** What suppliers sent from their own pages. Nothing changes until somebody accepts it here. */
export default function FromSuppliersPage() {
  const t = useT('purchasing')
  const sent = useApi(purchasingApi.submissions, { live: ['purchasing'] })
  return (
    <>
      <PageHeader title={t('from.title')} intro={t('from.intro')} />
      <QueryView query={sent}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title={t('from.empty')}
              body={t('from.empty_body')}
              action={
                <Link to="/purchasing/suppliers" className="underline">
                  {t('suppliers.title')}
                </Link>
              }
            />
          ) : (
            <ul className="grid gap-3">
              {list.map((s) => (
                <li key={s.id} className="grid gap-3 rounded-card border border-line bg-surface p-4">
                  <Submission sent={s} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}

function Submission({ sent }: { sent: SupplierSubmission }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const navigate = useNavigate()
  const { can } = useSession()
  const [reason, setReason] = useState('')
  const answer = useAction(purchasingApi.answerSubmission, {
    refreshes: [purchasingApi.submissions],
    onDone: ({ draftId }) => {
      // A bill goes on to the same check screen as a photographed one.
      if (draftId) navigate(`/purchasing/read-bill/${draftId}`)
    },
  })
  const who = name({ name: sent.supplierName, nameAr: sent.supplierNameAr })
  const send = (accept: boolean) =>
    answer.mutate({
      params: { id: sent.id },
      body: { accept, reason: accept ? null : reason.trim() || null },
    })
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {who} · {t(`portal.kind.${sent.kind}`)}
        </h2>
        <Badge>{t(`portal.status.${sent.status}`)}</Badge>
      </div>
      <p className="text-sm text-ink-soft">
        {format.date(sent.at)}
        {sent.orderNumber !== null && ` · ${t('supplier_page.title', { number: sent.orderNumber })}`}
        {sent.reference && (
          <>
            {' · '}
            <bdi>{sent.reference}</bdi>
          </>
        )}
      </p>
      {sent.note && <p>{sent.note}</p>}
      {sent.changes.map((c) => (
        <p key={`${c.name}:${c.packName}`}>
          {t('from.change', {
            item: c.name,
            pack: c.packName,
            was: format.number(c.was / 1_000),
            now: format.number(c.now / 1_000),
          })}
        </p>
      ))}
      {sent.expectedOn && <p>{t('from.new_date', { date: format.date(sent.expectedOn) })}</p>}
      {sent.prices.map((p) => (
        <p key={`${p.name}:${p.packName}`}>
          {t('from.price', { item: p.name, pack: p.packName, price: format.money(p.priceFils) })}
        </p>
      ))}
      {sent.fileId && (
        <a
          href={fileUrl(sent.fileId)}
          target="_blank"
          rel="noreferrer"
          className="justify-self-start underline"
        >
          {t('from.open_file')}
        </a>
      )}
      {sent.reason && <p className="text-ink-soft">{sent.reason}</p>}
      {answer.error && (
        <p role="alert" className="text-danger">
          {errorText(answer.error)}
        </p>
      )}
      {sent.status === 'new' && can('purchasing.order') && (
        <div className="grid gap-2">
          <TextField label={t('from.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button busy={answer.isPending} onClick={() => send(true)}>
              {t(sent.kind === 'bill' ? 'from.check_bill' : 'from.accept')}
            </Button>
            <Button variant="secondary" busy={answer.isPending} onClick={() => send(false)}>
              {t('from.decline')}
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
