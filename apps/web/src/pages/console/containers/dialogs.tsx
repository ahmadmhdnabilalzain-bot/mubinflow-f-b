import { type ContainerBoard, type ContainerLoan, containersApi, paymentsApi } from '@mubinflow/contracts'
import { addDays, localDate, newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { ApiError, useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, CheckboxField, Dialog, MoneyField, SelectField, TextField, useErrorText } from '@/shared/ui'

type Container = ContainerBoard['containers'][number]
const refreshes = [containersApi.board, paymentsApi.deposits]
const OWN_ERRORS = ['containers_out', 'containers_more_than_out', 'deposit_needs_all']

/** The money is payments', so its refusals are worded there. */
function useLoanError() {
  const own = useErrorText('segments')
  const money = useErrorText('payments')
  return (error: unknown) =>
    error instanceof ApiError && OWN_ERRORS.includes(error.code) ? own(error) : money(error)
}

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : 0)

export function LendDialog({ containers, onClose }: { containers: Container[]; onClose: () => void }) {
  const t = useT('segments')
  const tp = useT('payments')
  const name = useLocalName()
  const errorText = useLoanError()
  const { can } = useSession()
  const [loanId] = useState(newId)
  const [paymentId] = useState(newId)
  const [containerId, setContainer] = useState(containers[0]?.id ?? '')
  const [qty, setQty] = useState('1')
  const [holderName, setHolder] = useState('')
  const [holderPhone, setPhone] = useState('')
  const [dueOn, setDue] = useState(() => addDays(localDate(new Date()), 3))
  const [typed, setTyped] = useState<number | null>(null)
  const [method, setMethod] = useState<'cash' | 'card' | 'bank_transfer'>('cash')
  const container = containers.find((c) => c.id === containerId)
  const count = whole(qty)
  const amount = typed ?? count * (container?.depositFils ?? 0)
  const money = can('payments.take')
  const lend = useAction(containersApi.lend, { refreshes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('containers.lend')}
      footer={
        <Button
          size="lg"
          busy={lend.isPending}
          disabled={!container || count < 1 || holderName.trim().length < 2}
          onClick={() =>
            lend.mutate({
              params: { id: loanId },
              body: {
                containerId,
                qty: count,
                holderName: holderName.trim(),
                holderPhone: holderPhone.trim() || null,
                dueOn: dueOn || null,
                deposit: money && amount > 0 ? { paymentId, method, amountFils: amount } : null,
              },
            })
          }
        >
          {t('containers.give')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {lend.error && (
          <p role="alert" className="text-danger">
            {errorText(lend.error)}
          </p>
        )}
        <SelectField
          label={t('containers.what')}
          value={containerId}
          onChange={(e) => {
            setContainer(e.target.value)
            setTyped(null)
          }}
          options={containers.map((c) => ({
            value: c.id,
            label: `${name(c)} (${t('containers.count', { here: c.owned - c.out, owned: c.owned })})`,
          }))}
        />
        <TextField
          label={t('containers.how_many')}
          inputMode="numeric"
          dir="ltr"
          value={qty}
          onChange={(e) => {
            setQty(e.target.value)
            setTyped(null)
          }}
        />
        <TextField
          label={t('containers.who')}
          value={holderName}
          onChange={(e) => setHolder(e.target.value)}
        />
        <TextField
          label={t('containers.phone')}
          type="tel"
          dir="ltr"
          value={holderPhone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <TextField
          label={t('containers.due')}
          type="date"
          value={dueOn}
          onChange={(e) => setDue(e.target.value)}
        />
        {money && (
          <>
            <MoneyField label={t('containers.deposit')} value={amount} onChange={(v) => setTyped(v ?? 0)} />
            {amount > 0 && (
              <SelectField
                label={t('containers.paid_by')}
                value={method}
                onChange={(e) => setMethod(e.target.value as typeof method)}
                options={(['cash', 'card', 'bank_transfer'] as const).map((m) => ({
                  value: m,
                  label: tp(`method.${m}`),
                }))}
              />
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}

export function ReturnDialog({ loan, onClose }: { loan: ContainerLoan; onClose: () => void }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useLoanError()
  const [returnId] = useState(newId)
  const [refundId] = useState(newId)
  const [back, setBack] = useState(String(loan.outstanding))
  const [lost, setLost] = useState('0')
  const [giveBack, setGiveBack] = useState(true)
  const [terminal, setTerminal] = useState(false)
  const allHome = whole(back) === loan.outstanding && whole(lost) === 0 && loan.lost === 0
  const refunding = allHome && loan.heldFils > 0 && giveBack
  const take = useAction(containersApi.takeBack, { refreshes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('containers.return_title', { name: name(loan), holder: loan.holderName })}
      footer={
        <Button
          size="lg"
          busy={take.isPending}
          disabled={whole(back) + whole(lost) < 1}
          onClick={() =>
            take.mutate(
              {
                params: { id: loan.id },
                body: {
                  returnId,
                  back: whole(back),
                  lost: whole(lost),
                  refund: refunding ? { refundId, cardDone: terminal } : null,
                },
              },
              {
                onError: (error) => {
                  if (error.code === 'give_back_on_terminal') setTerminal(true)
                },
              },
            )
          }
        >
          {terminal ? t('containers.terminal_done') : t('containers.save_return')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {take.error && (
          <p role="alert" className="text-danger">
            {errorText(take.error)}
          </p>
        )}
        <TextField
          label={t('containers.back')}
          inputMode="numeric"
          dir="ltr"
          value={back}
          onChange={(e) => setBack(e.target.value)}
        />
        <TextField
          label={t('containers.broken')}
          inputMode="numeric"
          dir="ltr"
          value={lost}
          onChange={(e) => setLost(e.target.value)}
        />
        {loan.heldFils > 0 &&
          (allHome ? (
            <CheckboxField
              label={t('containers.give_back', { amount: format.money(loan.heldFils) })}
              checked={giveBack}
              onChange={setGiveBack}
            />
          ) : (
            <p className="text-sm text-ink-soft">{t('containers.held_until')}</p>
          ))}
      </div>
    </Dialog>
  )
}

export function ContainerDialog({
  container,
  onClose,
}: {
  container: Container | null
  onClose: () => void
}) {
  const t = useT('segments')
  const errorText = useErrorText('segments')
  const [id] = useState(() => container?.id ?? newId())
  const [nameEn, setName] = useState(container?.name ?? '')
  const [nameAr, setNameAr] = useState(container?.nameAr ?? '')
  const [owned, setOwned] = useState(String(container?.owned ?? 1))
  const [deposit, setDeposit] = useState<number | null>(container?.depositFils ?? null)
  const save = useAction(containersApi.save, { refreshes, onDone: onClose })
  const send = (archived: boolean) =>
    save.mutate({
      params: { id },
      body: { name: nameEn.trim(), nameAr, depositFils: deposit ?? 0, owned: whole(owned), archived },
    })
  return (
    <Dialog
      open
      onClose={onClose}
      title={container ? t('containers.change', { name: container.name }) : t('containers.add')}
      footer={
        <>
          {container && container.out === 0 && (
            <Button variant="quiet" onClick={() => send(true)}>
              {t('containers.stop_using')}
            </Button>
          )}
          <Button
            busy={save.isPending}
            disabled={!nameEn.trim() || whole(owned) < 1}
            onClick={() => send(false)}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField label={t('containers.name')} value={nameEn} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('containers.name_ar')}
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
        <TextField
          label={t('containers.owned')}
          inputMode="numeric"
          dir="ltr"
          value={owned}
          onChange={(e) => setOwned(e.target.value)}
        />
        <MoneyField label={t('containers.deposit_each')} value={deposit} onChange={setDeposit} />
      </div>
    </Dialog>
  )
}
