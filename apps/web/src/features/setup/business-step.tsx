import { identityApi, Trn } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField, useErrorText, useToast } from '@/shared/ui'

/** What is printed on every invoice: the legal name, the numbers and the address. */
export function BusinessStep() {
  const t = useT('setup')
  const toast = useToast()
  const errorText = useErrorText('setup')
  const { me, branch, can } = useSession()
  const company = me.company
  const [legalName, setLegalName] = useState(company.legalName)
  const [trn, setTrn] = useState(company.trn ?? '')
  const [licence, setLicence] = useState(branch.tradeLicenceNo ?? company.tradeLicenceNo ?? '')
  const [address, setAddress] = useState(branch.address ?? '')
  const [phone, setPhone] = useState(branch.phone ?? '')
  const saveCompany = useAction(identityApi.updateCompany, { refreshes: [identityApi.me] })
  const saveBranch = useAction(identityApi.updateBranch, { refreshes: [identityApi.me] })
  const trnWrong = trn.trim() !== '' && !Trn.safeParse(trn.trim()).success

  if (!can('identity.manage_company')) return <p>{t('ask_owner')}</p>

  const save = async () => {
    try {
      await saveCompany.mutateAsync({
        body: {
          name: company.name,
          legalName: legalName.trim() || company.name,
          legalNameAr: company.legalNameAr,
          trn: trn.trim() || null,
          tradeLicenceNo: company.tradeLicenceNo,
          language: company.language,
          largeTaxpayer: company.largeTaxpayer,
        },
      })
      const { id, runMode: _, ...rest } = branch
      await saveBranch.mutateAsync({
        params: { id },
        body: {
          ...rest,
          tradeLicenceNo: licence.trim() || null,
          address: address.trim() || null,
          phone: phone.trim() || null,
        },
      })
      toast('done', licence.trim() && address.trim() ? t('common:saved') : t('business.saved_not_done'))
    } catch (error) {
      toast('error', errorText(error))
    }
  }

  return (
    <form
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!trnWrong) void save()
      }}
    >
      <TextField
        label={t('business.legal_name')}
        value={legalName}
        onChange={(e) => setLegalName(e.target.value)}
      />
      <TextField
        label={t('business.licence')}
        hint={licence.trim() ? undefined : t('business.needed')}
        dir="ltr"
        value={licence}
        onChange={(e) => setLicence(e.target.value)}
      />
      <TextField
        label={t('business.trn')}
        hint={t('business.trn_hint')}
        dir="ltr"
        inputMode="numeric"
        value={trn}
        error={trnWrong ? t('business.trn_wrong') : undefined}
        onChange={(e) => setTrn(e.target.value)}
      />
      <TextField
        label={t('business.phone')}
        dir="ltr"
        type="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      <TextField
        className="sm:col-span-2"
        label={t('business.address')}
        hint={address.trim() ? undefined : t('business.needed')}
        value={address}
        onChange={(e) => setAddress(e.target.value)}
      />
      <Button
        type="submit"
        className="justify-self-start"
        busy={saveCompany.isPending || saveBranch.isPending}
      >
        {t('common:save')}
      </Button>
    </form>
  )
}
