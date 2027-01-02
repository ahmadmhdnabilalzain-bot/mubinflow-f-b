import { type Buyer, EMIRATES, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [orderingApi.order, orderingApi.board, paymentsApi.check, paymentsApi.doubts]

/** The company a bill is invoiced to. Over AED 10,000 the server insists on the address. */
export function CompanyForm({
  checkId,
  buyer,
  addressNeeded = false,
  onSaved,
}: {
  checkId: string
  buyer: Buyer | null
  addressNeeded?: boolean
  onSaved?: () => void
}) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const save = useAction(orderingApi.setBuyer, { refreshes: REFRESH })
  const [name, setName] = useState(buyer?.name ?? '')
  const [trn, setTrn] = useState(buyer?.trn ?? '')
  const [address, setAddress] = useState(buyer?.address ?? '')
  const [emirate, setEmirate] = useState(buyer?.emirate ?? '')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const company: Buyer = {
      ...buyer,
      name,
      trn: trn || null,
      address: address || null,
      emirate: emirate || null,
    }
    save.mutate(
      { params: { id: checkId }, body: { buyer: name.trim() ? company : null } },
      { onError: (e) => toast('error', errorText(e)), onSuccess: () => onSaved?.() },
    )
  }
  return (
    <form className="grid gap-2" onSubmit={submit}>
      <TextField label={t('bill.company_name')} value={name} onChange={(e) => setName(e.target.value)} />
      <TextField
        label={t('bill.company_trn')}
        dir="ltr"
        inputMode="numeric"
        value={trn}
        onChange={(e) => setTrn(e.target.value)}
      />
      <TextField
        label={t('bill.company_address')}
        hint={addressNeeded ? undefined : t('bill.company_address_hint')}
        required={addressNeeded}
        value={address}
        onChange={(e) => setAddress(e.target.value)}
      />
      <SelectField
        label={t('bill.company_emirate')}
        value={emirate}
        onChange={(e) => setEmirate(e.target.value)}
        options={[
          { value: '', label: t('bill.emirate_none') },
          ...EMIRATES.map((e) => ({ value: e, label: t(`common:emirate.${e}`) })),
        ]}
      />
      <Button type="submit" size="lg" variant="secondary" busy={save.isPending}>
        {t('common:save')}
      </Button>
    </form>
  )
}
