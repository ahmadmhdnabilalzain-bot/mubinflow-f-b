import { HouseAccounts } from '@/features/ledger/house-accounts'
import { useT } from '@/shared/i18n'
import { PageHeader, PrintButton } from '@/shared/ui'

export default function CustomerAccountsPage() {
  const t = useT('ledger')
  return (
    <>
      <PageHeader title={t('accounts.title')} intro={t('accounts.intro')} actions={<PrintButton />} />
      <HouseAccounts />
    </>
  )
}
