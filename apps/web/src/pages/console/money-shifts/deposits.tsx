import { type BankDeposit, paymentsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, Dialog, MoneyField, TextField, useErrorText, useToast } from '@/shared/ui'

/** Cash that left the till for the bank, until its slip has come back. */
export function BankDeposits({ from, to }: { from: string; to: string }) {
  const t = useT('payments')
  const format = useFormat()
  const { can } = useSession()
  const [confirming, setConfirming] = useState<BankDeposit | null>(null)
  const rows = useApi(paymentsApi.bankDeposits, { query: { from, to }, live: ['payments'] }).data ?? []
  if (rows.length === 0) return null
  return (
    <Card className="mt-6">
      <h2 className="mb-3 font-semibold">{t('deposits_bank.title')}</h2>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{format.money(row.amountFils)}</p>
              <p className="text-sm text-ink-soft">
                {[format.date(row.businessDay), row.takenBy, row.note].filter(Boolean).join(' · ')}
              </p>
              {row.slip && (
                <p className="text-sm text-ink-soft">
                  {t('deposits_bank.slip_of', { number: row.slip.reference, name: row.slip.confirmedBy })}
                  {row.slip.bankedFils !== null && row.slip.bankedFils !== row.amountFils && (
                    <span className="font-semibold text-warn">
                      {' · '}
                      {t('deposits_bank.banked_was', { amount: format.money(row.slip.bankedFils) })}
                    </span>
                  )}
                  {row.slip.fileId && (
                    <>
                      {' · '}
                      <a
                        className="underline"
                        href={fileUrl(row.slip.fileId)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('deposits_bank.see_slip')}
                      </a>
                    </>
                  )}
                </p>
              )}
            </div>
            <Badge tone={row.slip ? 'good' : 'warn'}>
              {t(row.slip ? 'deposits_bank.confirmed' : 'deposits_bank.waiting')}
            </Badge>
            {!row.slip && can('payments.settle') && (
              <Button variant="secondary" data-no-print onClick={() => setConfirming(row)}>
                {t('deposits_bank.confirm')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {confirming && <ConfirmDialog deposit={confirming} onClose={() => setConfirming(null)} />}
    </Card>
  )
}

function ConfirmDialog({ deposit, onClose }: { deposit: BankDeposit; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<File | null>(null)
  const [banked, setBanked] = useState<number | null>(deposit.amountFils)
  const [busy, setBusy] = useState(false)
  const confirm = useAction(paymentsApi.confirmDeposit, {
    refreshes: [paymentsApi.bankDeposits],
    onDone: onClose,
  })
  const save = async () => {
    setBusy(true)
    try {
      const slipFileId = slip ? (await uploadFile(slip, { origin: 'document' })).id : null
      await confirm.mutateAsync({
        params: { id: deposit.id },
        body: { reference, slipFileId, bankedFils: banked },
      })
    } catch (e) {
      toast('error', errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t('deposits_bank.confirm_title', { amount: format.money(deposit.amountFils) })}
      footer={
        <Button busy={busy} disabled={!reference.trim()} onClick={save}>
          {t('deposits_bank.confirm')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('deposits_bank.number')}
          dir="ltr"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        <MoneyField label={t('deposits_bank.banked')} value={banked} onChange={setBanked} />
        <TextField
          label={t('deposits_bank.photo')}
          type="file"
          accept="image/*,application/pdf"
          onChange={(e) => setSlip(e.target.files?.[0] ?? null)}
        />
      </div>
    </Dialog>
  )
}
