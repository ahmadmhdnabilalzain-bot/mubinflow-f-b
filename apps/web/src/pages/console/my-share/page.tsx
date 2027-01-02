import { partnersApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { Statement } from '@/features/ledger/partner-statement'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { EmptyState, PageHeader, QueryView, TextField } from '@/shared/ui'

export default function MySharePage() {
  const t = useT('ledger')
  const [month, setMonth] = useState('')
  const query = useApi(partnersApi.mine, { query: month ? { month } : {}, keepPrevious: true })
  return (
    <>
      <PageHeader title={t('partners.mine')} intro={t('partners.mine_intro')} />
      <TextField
        type="month"
        className="mb-4 max-w-60 print:hidden"
        label={t('partners.month')}
        value={month || (query.data?.[0]?.month ?? '')}
        onChange={(e) => setMonth(e.target.value)}
      />
      <QueryView query={query}>
        {(statements) =>
          statements.length === 0 ? (
            <EmptyState title={t('partners.not_linked')} body={t('partners.not_linked_body')} />
          ) : (
            <div className="grid gap-8">
              {statements.map((s) => (
                <Statement key={s.partnerId} statement={s} />
              ))}
            </div>
          )
        }
      </QueryView>
    </>
  )
}
