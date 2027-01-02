import { type Account, ledgerApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  ConfirmDialog,
  Dialog,
  MoneyField,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

interface Row {
  accountId: string
  amountFils: Fils | null
  note: string
}
const empty = (): Row => ({ accountId: '', amountFils: null, note: '' })

/** The month end's question about costs used and not billed yet, answered in one step. */
export function Accruals({
  month,
  to,
  done,
  answeredBranches,
}: {
  month: string
  to: string
  /** Somebody has answered for the month. */
  done: boolean
  answeredBranches: (string | null)[]
}) {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { branch } = useSession()
  const [rows, setRows] = useState<Row[] | null>(null)
  const accounts = useApi(ledgerApi.accounts)
  const answer = useAction(ledgerApi.answerAccruals, {
    refreshes: [ledgerApi.monthEnd, ledgerApi.journal, ledgerApi.statements],
    onDone: () => {
      setRows(null)
      toast('done', t('common:saved'))
    },
  })
  const [takingBack, setTakingBack] = useState(false)
  const takeBack = useAction(ledgerApi.takeBackAccruals, {
    refreshes: [ledgerApi.monthEnd, ledgerApi.journal, ledgerApi.statements],
    onDone: () => {
      setTakingBack(false)
      toast('done', t('common:saved'))
    },
  })
  const answeredHere = answeredBranches.includes(branch.id)
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const costs = (accounts.data ?? [])
    .filter((a: Account) => a.type === 'expense')
    .map((a) => ({ value: a.id, label: name(a) }))
  const change = (at: number, part: Partial<Row>) =>
    setRows((all) => all?.map((r, i) => (i === at ? { ...r, ...part } : r)) ?? null)
  const complete = (r: Row) => !!r.accountId && !!r.amountFils && r.amountFils > 0 && !!r.note.trim()
  return (
    <div className="grid w-full gap-2" data-no-print>
      {!done && <p className="text-sm">{t('month.accruals_ask')}</p>}
      <div className="flex flex-wrap gap-2">
        {!answeredHere && (
          <>
            <Button variant="secondary" size="sm" onClick={() => setRows([empty()])}>
              {t('month.accruals_book')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              busy={answer.isPending}
              onClick={() => answer.mutate({ body: { month, branchId: branch.id, items: [] } }, failed)}
            >
              {t('month.accruals_none')}
            </Button>
          </>
        )}
        {done && (
          <Button variant="quiet" size="sm" onClick={() => setTakingBack(true)}>
            {t('month.accruals_take_back')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={takingBack}
        onClose={() => setTakingBack(false)}
        onConfirm={() => takeBack.mutate({ body: { month } }, failed)}
        title={t('month.accruals_take_back')}
        body={t('month.accruals_take_back_body')}
        action={t('month.accruals_take_back')}
        busy={takeBack.isPending}
      />
      {rows && (
        <Dialog
          open
          onClose={() => setRows(null)}
          title={t('month.step_accruals')}
          description={t('month.accruals_body', { date: format.date(to) })}
          footer={
            <Button
              busy={answer.isPending}
              disabled={!rows.every(complete)}
              onClick={() =>
                answer.mutate(
                  {
                    body: {
                      month,
                      branchId: branch.id,
                      items: rows.map((r) => ({ ...r, amountFils: r.amountFils as number })),
                    },
                  },
                  failed,
                )
              }
            >
              {t('month.accruals_save')}
            </Button>
          }
        >
          <div className="grid gap-4">
            {rows.map((row, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added, never moved or taken away
              <div key={i} className="grid gap-2 border-line border-b pb-3 last:border-0">
                <SelectField
                  label={t('month.accruals_account')}
                  placeholder={t('choose')}
                  value={row.accountId}
                  onChange={(e) => change(i, { accountId: e.target.value })}
                  options={costs}
                />
                <MoneyField
                  label={t('month.accruals_amount')}
                  value={row.amountFils}
                  onChange={(amountFils) => change(i, { amountFils })}
                />
                <TextField
                  label={t('month.accruals_what')}
                  value={row.note}
                  onChange={(e) => change(i, { note: e.target.value })}
                />
              </div>
            ))}
            <div>
              <Button variant="quiet" size="sm" onClick={() => setRows([...rows, empty()])}>
                {t('month.accruals_row')}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
