import { type BillDraft, purchasingApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import {
  BillForm,
  type BillFormLine,
  type BillStart,
  blankBillLine,
  vatOf,
} from '@/features/purchasing/bill-form'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Loading, PageHeader, QueryView, useErrorText } from '@/shared/ui'

const amount = (fils: number | null) => (fils === null ? '' : (fils / 100).toFixed(2))

const startOf = (draft: BillDraft): BillStart => ({
  draftId: draft.id,
  supplierId: draft.supplierId ?? '',
  number: draft.number ?? '',
  date: draft.date ?? '',
  printed: draft.printed,
  lines: draft.lines.map(
    (l, i): BillFormLine => ({
      ...blankBillLine(),
      account: l.account as BillFormLine['account'],
      description: l.text,
      ingredientId: l.ingredientId ?? '',
      qty: l.qty,
      net: amount(l.netFils),
      // Where the bill gives no VAT for a line, the form starts from 5% and says when the totals differ.
      vat: l.vatFils === null ? vatOf(amount(l.netFils)) : amount(l.vatFils),
      vatTyped: l.vatFils !== null,
      receiptLineId: l.receiptLineId,
      readLine: i,
    }),
  ),
})

/** With nothing read there is still one empty line to type into. */
const withALine = (start: BillStart): BillStart =>
  start.lines.length ? start : { ...start, lines: [blankBillLine()] }

export default function ReadBillPage() {
  const t = useT('purchasing')
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [supplierId, setSupplier] = useState<string | undefined>()
  const draft = useApi(purchasingApi.billDraft, {
    params: { id },
    query: supplierId ? { supplierId } : {},
    live: ['purchasing'],
  })
  const done = () => navigate('/purchasing/bills')
  return (
    <>
      <PageHeader title={t('reading.title')} intro={t('reading.intro')} />
      <QueryView query={draft}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-2">
            {d.fileId ? <Picture draft={d} fileId={d.fileId} /> : <EInvoice draft={d} />}
            <div className="grid content-start gap-4">
              {d.status === 'ready' ? (
                <>
                  {d.practice && (
                    <p role="note" className="rounded-card border border-line p-3 text-warn">
                      {t('reading.practice_note')}
                    </p>
                  )}
                  {d.fromFile && (
                    <p role="note" className="rounded-card border border-line p-3 text-ink-soft">
                      {t(d.lines.length ? 'reading.from_file' : 'reading.nothing_read')}
                    </p>
                  )}
                  {d.printedSupplier && !d.supplierId && (
                    <p>{t('reading.unknown_supplier', { name: d.printedSupplier })}</p>
                  )}
                  {/* A new key when the supplier changes: the lines are joined again. */}
                  <BillForm
                    key={d.supplierId ?? ''}
                    initial={withALine(startOf(d))}
                    onSupplier={setSupplier}
                    onSaved={done}
                  />
                </>
              ) : d.status === 'posted' || d.status === 'discarded' ? (
                <p role="status">{t(`reading.is.${d.status}`)}</p>
              ) : d.status === 'failed' ? (
                <p role="alert" className="text-danger">
                  {t(`reading.problem.${problemKey(d.problem)}`)}
                </p>
              ) : (
                <div role="status" className="grid justify-items-center gap-2">
                  <Loading />
                  <p>{t('reading.reading')}</p>
                </div>
              )}
              {d.status !== 'posted' && d.status !== 'discarded' && <Actions draft={d} onDiscarded={done} />}
            </div>
          </div>
        )}
      </QueryView>
    </>
  )
}

const PROBLEMS = ['not_a_bill', 'wrong_key', 'not_connected', 'file_type', 'refusal', 'max_tokens'] as const
const problemKey = (problem: string | null) => PROBLEMS.find((p) => p === problem) ?? 'unreachable'

function Actions({ draft, onDiscarded }: { draft: BillDraft; onDiscarded: () => void }) {
  const t = useT('purchasing')
  const errorText = useErrorText('purchasing')
  const move = useAction(purchasingApi.moveDraft, {
    refreshes: [purchasingApi.billDraft, purchasingApi.billDrafts],
  })
  const act = async (action: 'retry' | 'discard') => {
    await move.mutateAsync({ params: { id: draft.id }, body: { action } })
    if (action === 'discard') onDiscarded()
  }
  return (
    <div className="flex flex-wrap gap-2">
      {draft.status === 'failed' && <Button onClick={() => act('retry')}>{t('reading.retry')}</Button>}
      <Button variant="quiet" onClick={() => act('discard')}>
        {t('reading.discard')}
      </Button>
      {move.error && (
        <p role="alert" className="w-full text-danger">
          {errorText(move.error)}
        </p>
      )}
    </div>
  )
}

/** What the supplier's e-invoice says, where a picture would be. */
function EInvoice({ draft }: { draft: BillDraft }) {
  const t = useT('purchasing')
  const format = useFormat()
  return (
    <section aria-label={t('reading.the_bill')} className="grid content-start gap-2 self-start">
      <p className="rounded-card border border-line bg-surface p-4">
        {t('bills.from_einvoice', {
          name: draft.printedSupplier ?? '',
          total: draft.printed.totalFils === null ? '' : format.money(draft.printed.totalFils),
        })}
        {draft.supplierId ? '' : ` ${t('bills.choose_supplier', { trn: draft.printedTrn ?? '' })}`}
      </p>
    </section>
  )
}

/** The paper itself, kept in view while its lines are checked. */
function Picture({ draft, fileId }: { draft: BillDraft; fileId: string }) {
  const t = useT('purchasing')
  const url = fileUrl(fileId)
  const size = 'h-[50dvh] w-full rounded-card border border-line lg:h-[80dvh]'
  return (
    <section
      aria-label={t('reading.the_bill')}
      className="grid content-start gap-2 lg:sticky lg:top-4 lg:self-start"
    >
      {draft.fileMime?.startsWith('image/') ? (
        <img
          src={url}
          alt={t('reading.the_bill')}
          className="max-h-[50dvh] w-full rounded-card border border-line object-contain lg:max-h-[80dvh]"
        />
      ) : (
        <Document url={url} mime={draft.fileMime ?? ''} className={size} />
      )}
      <a className="font-medium text-brand underline" href={url} target="_blank" rel="noreferrer">
        {t('bills.open_file')}
      </a>
    </section>
  )
}

/** A PDF or text is served as a download, so it is fetched and shown from what was fetched. */
function Document({ url, mime, className }: { url: string; mime: string; className: string }) {
  const t = useT('purchasing')
  const pdf = mime === 'application/pdf'
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    let made: string | null = null
    let gone = false
    const load = async () => {
      const response = await fetch(url)
      if (!response.ok) return
      // The type is set here, so that the frame can only ever show it as a PDF.
      const content = pdf
        ? URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'application/pdf' }))
        : await response.text()
      if (gone) return
      if (pdf) made = content
      setShown(content)
    }
    load().catch(() => setShown(null))
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [url, pdf])
  if (shown === null) return <Loading />
  return pdf ? (
    <iframe src={shown} title={t('reading.the_bill')} className={`${className} bg-white`} />
  ) : (
    <pre
      dir="auto"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a long bill must be scrollable with the keyboard
      tabIndex={0}
      className={`${className} overflow-auto bg-surface p-3 text-sm whitespace-pre-wrap`}
    >
      {shown}
    </pre>
  )
}
