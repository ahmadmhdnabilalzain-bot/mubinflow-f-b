import { complianceApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, TextField, useErrorText, useToast } from '@/shared/ui'

/**
 * Asks a licensed venue for its liquor licence where it is set up, before a bartender finds out at the till: without
 * it on file nothing with alcohol is sold. Shows nothing once it is recorded, or where it is not asked for.
 */
export function AlcoholLicence() {
  const { branch, can } = useSession()
  if (!branch.alcoholLicensed || !can('compliance.manage')) return null
  return <Asking />
}

function Asking() {
  const t = useT('compliance')
  const serving = useApi(complianceApi.serving, { live: ['compliance'] })
  const overview = useApi(complianceApi.overview, { live: ['compliance'] })
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const [number, setNumber] = useState('')
  const [expiresOn, setExpiresOn] = useState('')
  const record = useAction(complianceApi.addRecord, {
    refreshes: [complianceApi.serving, complianceApi.overview],
    onDone: () => toast('done', t('alcohol.recorded')),
  })
  const reason = serving.data?.alcohol.reason
  const item = overview.data?.items.find((i) => i.ruleKey?.startsWith('alcohol_licence_'))
  if (!item || (reason !== 'licence_missing' && reason !== 'licence_expired')) return null
  return (
    <Card title={t('alcohol.licence_title')}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          record.mutate(
            { params: { id: item.id }, body: { expiresOn, ...(number.trim() ? { number } : {}) } },
            { onError: (error) => toast('error', errorText(error)) },
          )
        }}
      >
        <p className="text-warn">{t(reason === 'licence_expired' ? 'alcohol.expired' : 'alcohol.why')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('alcohol.number')} value={number} onChange={(e) => setNumber(e.target.value)} />
          <TextField
            label={t('alcohol.until')}
            type="date"
            required
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
          />
        </div>
        <Button type="submit" className="justify-self-start" busy={record.isPending} disabled={!expiresOn}>
          {t('alcohol.record')}
        </Button>
      </form>
    </Card>
  )
}
