import { purchasingApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, QueryView, TextField, useErrorText, useToast } from '@/shared/ui'

/** The supplier's own page: make its link, send it, and withdraw it. The link is shown only when it is made. */
export function SupplierLinkPanel({ supplierId }: { supplierId: string }) {
  const t = useT('purchasing')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const link = useApi(purchasingApi.supplierLink, { params: { id: supplierId }, live: ['purchasing'] })
  const refreshes = [purchasingApi.supplierLink]
  const make = useAction(purchasingApi.makeSupplierLink, { refreshes })
  const revoke = useAction(purchasingApi.revokeSupplierLink, { refreshes, onDone: () => make.reset() })
  const params = { id: supplierId }
  const url = make.data?.url
  const error = make.error ?? revoke.error
  return (
    <div className="grid gap-3">
      <p className="text-ink-soft">{t('link.intro')}</p>
      {error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      <QueryView query={link}>
        {({ active }) => (
          <div className="grid gap-3">
            {active && (
              <p role="status">
                {!active.ended && t('link.active', { date: format.date(active.createdAt) })}{' '}
                {active.ended ? t('link.ended') : active.openedAt ? t('link.opened') : t('link.not_opened')}
              </p>
            )}
            {url && (
              <>
                <TextField label={t('link.url')} hint={t('link.once')} dir="ltr" readOnly value={url} />
                <Button
                  variant="secondary"
                  className="justify-self-start"
                  onClick={() =>
                    void navigator.clipboard.writeText(url).then(() => toast('done', t('link.copied')))
                  }
                >
                  {t('link.copy')}
                </Button>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button busy={make.isPending} onClick={() => make.mutate({ params })}>
                {t(active ? 'link.renew' : 'link.make')}
              </Button>
              {active && (
                <Button variant="secondary" busy={revoke.isPending} onClick={() => revoke.mutate({ params })}>
                  {t('link.withdraw')}
                </Button>
              )}
            </div>
          </div>
        )}
      </QueryView>
    </div>
  )
}
