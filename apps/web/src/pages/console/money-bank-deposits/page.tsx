import { type BankDeposit, paymentsApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { FilePicker } from '@/features/compliance/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Cash taken to the bank, followed until the bank's slip is in. */
export default function BankDepositsPage() {
  const t = useT('payments')
  const format = useFormat()
  const today = localDate(new Date())
  const [from, setFrom] = useState(addDays(today, -30))
  const [to, setTo] = useState(today)
  const deposits = useApi(paymentsApi.bankDeposits, { query: { from, to }, live: ['payments'] })
  const [confirming, setConfirming] = useState<BankDeposit | null>(null)
  return (
    <>
      <PageHeader title={t('bank.title')} intro={t('bank.intro')} />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <TextField
          label={t('bank.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField label={t('bank.to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <QueryView query={deposits}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('bank.none')} body={t('bank.none_hint')} />
          ) : (
            <div className="grid gap-3">
              <div className="flex gap-2">
                <ExportButton
                  fileName={t('bank.title')}
                  rows={rows}
                  columns={[
                    { header: t('bank.taken'), value: (r) => format.dateTime(r.at) },
                    { header: t('bank.by'), value: (r) => r.takenBy },
                    { header: t('drawer.amount'), kind: 'money', value: (r) => r.amountFils },
                    { header: t('bank.slip'), value: (r) => r.confirmation?.slipNumber ?? '' },
                    {
                      header: t('bank.banked'),
                      kind: 'money',
                      value: (r) => r.confirmation?.bankedFils ?? null,
                    },
                  ]}
                />
                <PrintButton />
              </div>
              <Table
                caption={t('bank.title')}
                rows={rows}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'taken', header: t('bank.taken'), cell: (r) => format.dateTime(r.at) },
                  { key: 'by', header: t('bank.by'), cell: (r) => r.takenBy },
                  { key: 'amount', header: t('drawer.amount'), cell: (r) => format.money(r.amountFils) },
                  {
                    key: 'slip',
                    header: t('bank.slip'),
                    cell: (r) =>
                      r.confirmation ? (
                        <span>
                          <bdi dir="ltr">{r.confirmation.slipNumber}</bdi>
                          {r.confirmation.bankedFils !== r.amountFils && (
                            <Badge tone="warn">{format.money(r.confirmation.bankedFils)}</Badge>
                          )}
                          {r.confirmation.fileId && (
                            <a className="ms-2 underline" href={`/api/files/${r.confirmation.fileId}`}>
                              {t('bank.picture')}
                            </a>
                          )}
                        </span>
                      ) : (
                        <Button variant="secondary" onClick={() => setConfirming(r)}>
                          {t('bank.add_slip')}
                        </Button>
                      ),
                  },
                ]}
              />
            </div>
          )
        }
      </QueryView>
      {confirming && <SlipDialog deposit={confirming} onClose={() => setConfirming(null)} />}
    </>
  )
}

function SlipDialog({ deposit, onClose }: { deposit: BankDeposit; onClose: () => void }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [slip, setSlip] = useState('')
  const [banked, setBanked] = useState<number | null>(deposit.amountFils)
  const [files, setFiles] = useState<string[]>([])
  const confirm = useAction(paymentsApi.confirmBankDeposit, {
    refreshes: [paymentsApi.bankDeposits],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t('bank.add_slip')}
      footer={
        <Button
          busy={confirm.isPending}
          disabled={!slip.trim() || banked === null}
          onClick={() =>
            confirm.mutate(
              {
                params: { id: deposit.id },
                body: { slipNumber: slip.trim(), bankedFils: banked ?? 0, fileId: files[0] ?? null },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('bank.confirm')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('bank.slip')} dir="ltr" value={slip} onChange={(e) => setSlip(e.target.value)} />
        <MoneyField label={t('bank.banked')} value={banked} onChange={setBanked} />
        <FilePicker label={t('bank.picture')} value={files} onChange={setFiles} />
      </div>
    </Dialog>
  )
}
