import { type Branch, syncApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, Dialog, useErrorText } from '@/shared/ui'

/** Moving back is harmless while the venue answers. Without it, sales may be missing, so the owner must say so. */
export function TakeBackDialog({
  branch,
  online,
  onClose,
}: {
  branch: Branch
  online: boolean
  onClose: () => void
}) {
  const t = useT('sync')
  const localName = useLocalName()
  const errorText = useErrorText('sync')
  const [lost, setLost] = useState(false)
  const takeBack = useAction(syncApi.takeBack, { refreshes: [syncApi.listServers], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('take_back.title', { branch: localName(branch) })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            variant={online ? 'primary' : 'danger'}
            busy={takeBack.isPending}
            disabled={!online && !lost}
            onClick={() => takeBack.mutate({ params: { branchId: branch.id }, body: { force: !online } })}
          >
            {t('servers.to_cloud')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {online ? (
          <p>{t('take_back.online')}</p>
        ) : (
          <>
            <p>{t('take_back.offline')}</p>
            <p>{t('take_back.offline_numbers')}</p>
            <CheckboxField label={t('take_back.lost')} checked={lost} onChange={setLost} />
          </>
        )}
        {takeBack.error && (
          <p role="alert" className="text-danger">
            {errorText(takeBack.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
