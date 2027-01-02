import { peopleApi } from '@mubinflow/contracts'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { call } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { Button, Card, useErrorText, useToast } from '@/shared/ui'

/** The law gives everybody a copy of what is held about them: this saves it as a file on their own phone. */
export function MyDataCard() {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const data = await call(peopleApi.myData)
      const address = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      )
      const link = document.createElement('a')
      link.href = address
      link.download = `my-data-${data.generatedAt.slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(address)
    } catch (error) {
      toast('error', errorText(error))
    }
    setBusy(false)
  }
  return (
    <Card title={t('my.data')}>
      <p className="mb-3 text-sm text-ink-soft">{t('my.data_hint')}</p>
      <Button
        size="lg"
        variant="secondary"
        busy={busy}
        onClick={download}
        icon={<Download className="size-5" aria-hidden />}
      >
        {t('my.data_download')}
      </Button>
    </Card>
  )
}
