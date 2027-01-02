import {
  channelsApi,
  type Difference,
  STATEMENT_COLUMNS,
  type StatementColumn,
  type StatementDetail,
} from '@mubinflow/contracts'
import { formatAed, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { ApiError, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  ImportDialog,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Headings the apps may use. Guesses only: whoever reads the first file of an app matches the columns. */
const GUESSES: Record<StatementColumn, string[]> = {
  ref: ['order id', 'order number', 'order no', 'reference', 'رقم الطلب'],
  net: ['net', 'net amount', 'net payout', 'payout', 'amount payable', 'صافي المبلغ'],
  date: ['date', 'order date', 'تاريخ الطلب'],
  gross: ['gross', 'order value', 'order total', 'subtotal'],
  commission: ['commission', 'commission amount'],
  commissionVat: ['commission vat', 'vat on commission', 'vat'],
  promotion: ['promotion', 'promo', 'discount funded by restaurant'],
  refund: ['refund', 'refunds', 'adjustment'],
  otherFees: ['other fees', 'fees', 'service fee'],
}

export function PayoutsTab() {
  const t = useT('channels')
  const format = useFormat()
  const statements = useApi(channelsApi.statements, { live: ['channels'] })
  const [reading, setReading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const read = <Button onClick={() => setReading(true)}>{t('payouts.read')}</Button>
  return (
    <div className="grid gap-4">
      <p className="text-ink-soft">{t('payouts.intro')}</p>
      <div className="flex flex-wrap gap-2">
        {read}
        <ExportButton
          fileName={t('tab.payouts')}
          rows={statements.data ?? []}
          columns={[
            { header: t('statement.app'), value: (s) => s.appName },
            { header: t('statement.paid_on'), kind: 'date', value: (s) => s.paidOn },
            { header: t('statement.orders'), value: (s) => s.orders },
            { header: t('statement.net'), kind: 'money', value: (s) => s.netFils },
            { header: t('statement.claim'), kind: 'money', value: (s) => s.claimFils },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={statements}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('payouts.none')} action={read} />
          ) : (
            <Table
              caption={t('tab.payouts')}
              rows={list}
              rowKey={(s) => s.id}
              onOpen={(s) => setOpen(s.id)}
              openLabel={(s) => t('statement.open_one', { app: s.appName })}
              columns={[
                {
                  key: 'app',
                  header: t('statement.app'),
                  cell: (s) => (
                    <>
                      {s.appName}
                      <span className="block text-sm text-ink-soft">{format.date(s.paidOn)}</span>
                    </>
                  ),
                },
                {
                  key: 'net',
                  header: t('statement.net'),
                  align: 'end',
                  cell: (s) => format.money(s.netFils),
                },
                {
                  key: 'claim',
                  header: t('statement.claim'),
                  align: 'end',
                  cell: (s) => (s.claimFils > 0 ? format.money(s.claimFils) : '—'),
                },
                {
                  key: 'books',
                  header: t('statement.status'),
                  optional: true,
                  cell: (s) => (
                    <Badge tone={s.bookedAt ? 'good' : 'warn'}>
                      {t(s.bookedAt ? 'statement.booked' : 'statement.open')}
                    </Badge>
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {open && <StatementCard key={open} id={open} onClose={() => setOpen(null)} />}
      {reading && <ReadDialog onClose={() => setReading(false)} onRead={(s) => setOpen(s.id)} />}
    </div>
  )
}

function ReadDialog({ onClose, onRead }: { onClose: () => void; onRead: (s: StatementDetail) => void }) {
  const t = useT('channels')
  const errorText = useErrorText('channels')
  const accounts = useApi(channelsApi.accounts)
  const [picked, setPicked] = useState('')
  const [paidOn, setPaidOn] = useState(() => localDate(new Date()))
  const [received, setReceived] = useState<number | null>(null)
  const [choosing, setChoosing] = useState(false)
  const read = useAction(channelsApi.readStatement, {
    refreshes: [channelsApi.statements, channelsApi.accounts],
  })
  const account = accounts.data?.find((a) => a.id === picked) ?? accounts.data?.[0]
  if (!account) {
    return (
      <Dialog open onClose={onClose} title={t('payouts.read')}>
        <QueryView query={accounts}>{() => <p>{t('none_apps')}</p>}</QueryView>
      </Dialog>
    )
  }
  if (!choosing) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('payouts.read')}
        footer={<Button onClick={() => setChoosing(true)}>{t('payouts.continue')}</Button>}
      >
        <div className="grid gap-4">
          <SelectField
            label={t('payouts.app')}
            value={account.id}
            onChange={(e) => setPicked(e.target.value)}
            options={(accounts.data ?? []).map((a) => ({
              value: a.id,
              label: `${a.name} · ${a.branchName}`,
            }))}
          />
          <TextField
            label={t('payouts.paid_on')}
            type="date"
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value)}
          />
          <MoneyField label={t('payouts.received')} value={received} onChange={setReceived} />
        </div>
      </Dialog>
    )
  }
  return (
    <ImportDialog
      title={`${t('payouts.read')} · ${account.name}`}
      hint={t('payouts.hint')}
      // What was matched last time is tried first.
      fields={STATEMENT_COLUMNS.map((key) => ({
        key,
        label: t(`column.${key}`),
        required: key === 'ref' || key === 'net',
        guesses: [...(account.columns[key] ? [account.columns[key].toLowerCase()] : []), ...GUESSES[key]],
      }))}
      onClose={onClose}
      onImport={async (rows) => {
        try {
          const result = await read.mutateAsync({
            body: {
              appId: account.id,
              fileName: account.name,
              paidOn,
              receivedFils: received,
              columns: {},
              rows: rows.map((r) => ({ ...r, ref: r.ref ?? '', net: r.net ?? '' })),
            },
          })
          onRead(result)
        } catch (error) {
          throw new Error(error instanceof ApiError ? errorText(error) : String(error))
        }
      }}
    />
  )
}

function StatementCard({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const { me } = useSession()
  const detail = useApi(channelsApi.statement, { params: { id }, live: ['channels'] })
  const refreshes = [channelsApi.statement, channelsApi.statements]
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const book = useAction(channelsApi.bookStatement, { refreshes })
  const remove = useAction(channelsApi.removeStatement, { refreshes, onDone: onClose })
  const accept = useAction(channelsApi.acceptDifference, { refreshes })
  const reverse = useAction(channelsApi.reverseSale, { refreshes })
  return (
    <QueryView query={detail}>
      {(s) => {
        const claims = s.differences.filter((d) => d.state === 'open' && d.claimFils > 0)
        const line = (d: Difference) =>
          t('claim.line', {
            ref: d.ref ?? '—',
            day: d.orderDay ? format.date(d.orderDay) : format.date(s.paidOn),
            what: t(`diff.${d.kind}`),
            amount: formatAed(d.claimFils),
          })
        const message = [
          t('claim.greeting', { date: format.date(s.paidOn), restaurant: me.company.name }),
          ...claims.map(line),
          t('claim.end', { amount: formatAed(claims.reduce((sum, d) => sum + d.claimFils, 0)) }),
        ].join('\n')
        return (
          <Card
            title={t('statement.title', { app: s.appName, date: format.date(s.paidOn) })}
            actions={
              <Button variant="quiet" onClick={onClose}>
                {t('back')}
              </Button>
            }
          >
            <div className="grid gap-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ['statement.net', s.netFils],
                    ['statement.commission', s.commissionFils],
                    ['statement.vat', s.commissionVatFils],
                    ['statement.claim', s.claimFils],
                  ] as const
                ).map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-sm text-ink-soft">{t(key)}</dt>
                    <dd className="num text-xl font-semibold">{format.money(value)}</dd>
                  </div>
                ))}
              </dl>
              {!s.bookedAt && (
                <div className="flex flex-wrap gap-2">
                  <Button busy={book.isPending} onClick={() => book.mutate({ params: { id } }, failed)}>
                    {t('statement.book')}
                  </Button>
                  <Button variant="secondary" onClick={() => remove.mutate({ params: { id } }, failed)}>
                    {t('statement.remove')}
                  </Button>
                </div>
              )}
              <h3 className="font-semibold">{t('diff.title')}</h3>
              {s.differences.length === 0 ? (
                <p className="text-ink-soft">{t('statement.clean')}</p>
              ) : (
                <>
                  <ExportButton
                    fileName={t('diff.title')}
                    rows={s.differences}
                    columns={[
                      { header: t('diff.ref'), value: (d) => d.ref ?? '' },
                      { header: t('diff.kind'), value: (d) => t(`diff.${d.kind}`), width: 30 },
                      { header: t('diff.expected'), kind: 'money', value: (d) => d.expectedFils },
                      { header: t('diff.actual'), kind: 'money', value: (d) => d.actualFils },
                      { header: t('diff.claim'), kind: 'money', value: (d) => d.claimFils },
                    ]}
                  />
                  <ul className="grid gap-2">
                    {s.differences.map((d) => (
                      <li
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line p-3"
                      >
                        <span>
                          <span className="font-medium">
                            <bdi dir="ltr">{d.ref ?? '—'}</bdi> · {t(`diff.${d.kind}`)}
                          </span>
                          <span className="block text-sm text-ink-soft">
                            {t('diff.expected')} {format.amount(d.expectedFils)} · {t('diff.actual')}{' '}
                            {format.amount(d.actualFils)}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="num font-semibold">{format.money(d.claimFils)}</span>
                          <Badge tone={d.state === 'open' ? 'warn' : 'neutral'}>
                            {t(`diff.state.${d.state}`)}
                          </Badge>
                          {s.bookedAt && d.state === 'open' && (
                            <Button
                              variant="secondary"
                              onClick={() => accept.mutate({ params: { id: d.id } }, failed)}
                            >
                              {t('diff.accept')}
                            </Button>
                          )}
                          {d.canReverse && (
                            <Button
                              variant="secondary"
                              onClick={() => reverse.mutate({ params: { id: d.id } }, failed)}
                            >
                              {t('diff.reverse')}
                            </Button>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {claims.length > 0 && (
                <div className="grid justify-items-start gap-2">
                  <TextArea
                    className="w-full"
                    label={t('claim.title')}
                    rows={claims.length + 4}
                    readOnly
                    value={message}
                  />
                  <Button
                    variant="secondary"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(message)
                        .then(() => toast('done', t('claim.copied')))
                        .catch(() => {})
                    }
                  >
                    {t('claim.copy')}
                  </Button>
                </div>
              )}
            </div>
          </Card>
        )
      }}
    </QueryView>
  )
}
