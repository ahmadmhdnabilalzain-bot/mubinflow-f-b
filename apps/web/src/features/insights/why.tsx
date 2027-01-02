import { insightsApi, type WhyAnswer, type WhyQuery } from '@mubinflow/contracts'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Dialog, ExportButton, QueryView } from '@/shared/ui'

/** What is asked, without what only the list itself adds. */
export type Why = Omit<WhyQuery, 'from' | 'to' | 'compare'> & { from: string; to: string }

function useValueText() {
  const format = useFormat()
  return (kind: WhyAnswer['kind'], value: number) =>
    kind === 'money' ? format.money(value) : format.number(kind === 'qty' ? value / 1_000 : value)
}

/** A figure that can be asked why: pressing it lists the bills behind it. */
export function WhyButton({
  why,
  title,
  children,
  label,
}: {
  why: Why
  /** What the figure is, for the top of the list. */
  title: string
  /** What is shown in the button. */
  children: React.ReactNode
  /** Read aloud instead of the bare number. */
  label: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={label}
        className="text-brand underline decoration-dotted underline-offset-4 print:text-ink print:no-underline"
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open && <WhyDialog why={why} title={title} onClose={() => setOpen(false)} />}
    </>
  )
}

function WhyDialog({ why, title, onClose }: { why: Why; title: string; onClose: () => void }) {
  const t = useT('insights')
  const query = useApi(insightsApi.why, { query: why })
  return (
    <Dialog open onClose={onClose} kind="panel" title={title} description={t('why.intro')}>
      <QueryView query={query}>{(answer) => <Bills title={title} answer={answer} />}</QueryView>
    </Dialog>
  )
}

function Bills({ title, answer }: { title: string; answer: WhyAnswer }) {
  const t = useT('insights')
  const format = useFormat()
  const text = useValueText()
  const [open, setOpen] = useState<string | null>(null)
  if (answer.rows.length === 0) return <p className="text-ink-soft">{t('why.none')}</p>
  const name = (row: WhyAnswer['rows'][number]) =>
    row.number === null
      ? t('why.given_back')
      : row.creditNote
        ? t('why.credit_note', { number: row.number })
        : row.number
  const where = (row: WhyAnswer['rows'][number]) =>
    [row.channel ? t(`code.${row.channel}` as 'code.waiter') : null, row.table].filter(Boolean).join(' · ')
  return (
    <div className="grid gap-3">
      <div>
        <ExportButton
          fileName={title}
          rows={answer.rows}
          columns={[
            { header: t('why.bill'), value: name },
            { header: t('col.at'), value: (r) => r.at, kind: 'datetime' },
            { header: t('why.where'), value: where },
            {
              header: title,
              value: (r) =>
                answer.kind === 'money' ? r.value : answer.kind === 'qty' ? r.value / 1_000 : r.value,
              kind: answer.kind === 'money' ? 'money' : 'number',
            },
          ]}
        />
      </div>
      <ul className="divide-y divide-line">
        {answer.rows.map((row, i) => {
          const key = row.saleId ?? `refund-${i}`
          return (
            <li key={key} className="py-1">
              <button
                type="button"
                disabled={row.saleId === null}
                aria-expanded={open === key}
                className="flex min-h-11 w-full items-center justify-between gap-3 text-start"
                onClick={() => setOpen(open === key ? null : key)}
              >
                <span>
                  <span className="block font-medium">
                    <bdi>{name(row)}</bdi>
                  </span>
                  <span className="block text-sm text-ink-soft">
                    {[format.dateTime(row.at), where(row)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">{text(answer.kind, row.value)}</span>
                  {row.saleId && <ChevronDown className="size-4 text-ink-soft" aria-hidden />}
                </span>
              </button>
              {open === key && row.saleId && <Bill id={row.saleId} />}
            </li>
          )
        })}
      </ul>
      {answer.restCount > 0 && (
        <p className="flex justify-between gap-3 border-t border-line pt-2 text-ink-soft">
          <span>{t('why.rest', { count: answer.restCount })}</span>
          <span className="num">{text(answer.kind, answer.restValue)}</span>
        </p>
      )}
      <p
        className="flex justify-between gap-3 border-t-2 border-line pt-2 font-semibold"
        data-testid="why-total"
      >
        <span>{t('why.together', { count: answer.bills })}</span>
        <span className="num">{text(answer.kind, answer.value)}</span>
      </p>
    </div>
  )
}

function Bill({ id }: { id: string }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const query = useApi(insightsApi.whyBill, { params: { id } })
  const row = (label: string, fils: number) => (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className="num">{format.money(fils)}</dd>
    </div>
  )
  return (
    <QueryView query={query}>
      {(bill) => (
        <dl className="mb-2 grid gap-1 rounded-card bg-sunken p-3 text-sm">
          {bill.lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a bill can have equal lines
            <div key={i} className="flex justify-between gap-3">
              <dt>
                {format.number(line.qty / 1_000)} × {localName(line)}
              </dt>
              <dd className="num">{format.money(line.netFils)}</dd>
            </div>
          ))}
          <div className="mt-1 border-t border-line pt-1">
            {row(t('col.net'), bill.netFils)}
            {bill.serviceChargeFils !== 0 && row(t('col.service'), bill.serviceChargeFils)}
            {bill.municipalityFeeFils !== 0 && row(t('col.fee'), bill.municipalityFeeFils)}
            {row(t('col.vat'), bill.vatFils)}
            {row(t('col.total'), bill.totalFils)}
          </div>
        </dl>
      )}
    </QueryView>
  )
}
