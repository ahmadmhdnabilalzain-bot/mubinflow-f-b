import { taxApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, LinkButton, QueryView } from '@/shared/ui'

/** What goes on top of the price list. Shown as it stands, for the owner to confirm or change. */
export function ChargesStep({ onConfirm, done }: { onConfirm: () => void; done: boolean }) {
  const t = useT('setup')
  const settings = useApi(taxApi.feeSettings)
  const percent = (bp: number) => `${bp / 100}%`
  return (
    <QueryView query={settings}>
      {(data) => (
        <div className="grid gap-3">
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            <dt>{t('charges.vat')}</dt>
            <dd className="num">
              {data.vatRegistered
                ? t('charges.inside', { rate: percent(data.vatBp) })
                : t('charges.not_registered')}
            </dd>
            <dt>{t('charges.service')}</dt>
            <dd className="num">{percent(data.current?.serviceChargeBp ?? 0)}</dd>
            <dt>{t('charges.municipality')}</dt>
            <dd className="num">{percent(data.current?.municipalityFeeBp ?? 0)}</dd>
          </dl>
          {data.current && <p className="text-ink-soft">{t(`charges.basis.${data.current.priceBasis}`)}</p>}
          {data.suggestion?.rateBp != null && data.suggestion.rateBp !== data.current?.municipalityFeeBp && (
            <p className="text-warn">{t('charges.suggestion', { rate: percent(data.suggestion.rateBp) })}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {!done && <Button onClick={onConfirm}>{t('charges.confirm')}</Button>}
            <LinkButton to="/settings/charges" variant="secondary">
              {t('charges.change')}
            </LinkButton>
          </div>
        </div>
      )}
    </QueryView>
  )
}
