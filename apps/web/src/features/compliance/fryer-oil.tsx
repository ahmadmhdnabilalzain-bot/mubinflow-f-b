import { complianceApi, type Fryer } from '@mubinflow/contracts'
import { Droplet } from 'lucide-react'
import { useState } from 'react'
import { useHasFeature } from '@/entities/account'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button, Dialog, LinkButton, TextField, useErrorText, useToast } from '@/shared/ui'

/** Each fryer's oil on the safety screen: what it has fried, the change and the check. */
export function FryerOil({ onCheck }: { onCheck: (equipmentId: string, name: string) => void }) {
  const t = useT('compliance')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const { can } = useSession()
  const list = useApi(complianceApi.fryers, { live: ['compliance.checks'] })
  const [editing, setEditing] = useState<Fryer | null>(null)
  const changed = useAction(complianceApi.oilChanged, {
    refreshes: [complianceApi.fryers],
    onDone: () => toast('done', t('oil_use.saved')),
  })
  if (!list.data?.length) return null
  return (
    <section aria-label={t('oil_use.title')} className="grid gap-3">
      <h2 className="text-lg font-semibold">{t('oil_use.title')}</h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {list.data.map((fryer) => (
          <li
            key={fryer.equipmentId}
            aria-label={fryer.name}
            className={cx(
              'grid gap-2 rounded-card border-2 p-4 text-lg',
              fryer.due ? 'border-warn bg-warn-soft' : 'border-line bg-surface',
            )}
          >
            <p className="text-xl font-semibold">
              <bdi>{fryer.name}</bdi>
            </p>
            <p className="text-2xl font-bold num">
              {fryer.baskets === null
                ? t('oil_use.not_counting')
                : fryer.changeAfterBaskets === null
                  ? t('oil_use.baskets', { count: fryer.baskets })
                  : t('oil_use.of', { count: fryer.baskets, limit: fryer.changeAfterBaskets })}
            </p>
            {fryer.due && <p className="font-bold">{t('oil_use.due')}</p>}
            {fryer.changedAt && (
              <p>
                {t('oil_use.changed_at', {
                  when: format.dateTime(fryer.changedAt),
                  name: fryer.changedBy ?? '',
                })}
              </p>
            )}
            {fryer.checkedAt && (
              <p>
                {t(fryer.checkPassed ? 'oil_use.checked_ok' : 'oil_use.checked_bad', {
                  when: format.dateTime(fryer.checkedAt),
                })}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="lg"
                icon={<Droplet className="size-5" aria-hidden />}
                busy={changed.isPending}
                onClick={() =>
                  changed.mutate(
                    { params: { id: fryer.equipmentId } },
                    { onError: (e) => toast('error', errorText(e)) },
                  )
                }
              >
                {t('oil_use.change')}
              </Button>
              <Button size="lg" variant="secondary" onClick={() => onCheck(fryer.equipmentId, fryer.name)}>
                {t('oil_use.check')}
              </Button>
              {can('compliance.manage') && (
                <Button size="lg" variant="secondary" onClick={() => setEditing(fryer)}>
                  {t('oil_use.limit')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {editing && <Rule fryer={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

function Rule({ fryer, onClose }: { fryer: Fryer; onClose: () => void }) {
  const t = useT('compliance')
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const [limit, setLimit] = useState(String(fryer.changeAfterBaskets ?? ''))
  const [each, setEach] = useState(String(fryer.portionsPerBasket))
  const save = useAction(complianceApi.saveFryerRule, { refreshes: [complianceApi.fryers], onDone: onClose })
  const digits = (value: string) => value.replace(/\D/g, '').slice(0, 5)
  return (
    <Dialog open onClose={onClose} title={fryer.name}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(
            {
              params: { id: fryer.equipmentId },
              body: { changeAfterBaskets: Number(limit), portionsPerBasket: Number(each) },
            },
            { onError: (error) => toast('error', errorText(error)) },
          )
        }}
      >
        <TextField
          label={t('oil_use.after')}
          inputMode="numeric"
          dir="ltr"
          required
          value={limit}
          onChange={(e) => setLimit(digits(e.target.value))}
        />
        <TextField
          label={t('oil_use.per_basket')}
          hint={t('oil_use.per_basket_hint')}
          inputMode="numeric"
          dir="ltr"
          required
          value={each}
          onChange={(e) => setEach(digits(e.target.value))}
        />
        <Button type="submit" size="lg" busy={save.isPending} disabled={!Number(limit) || !Number(each)}>
          {t('oil_use.keep')}
        </Button>
      </form>
    </Dialog>
  )
}

/** On the kitchen screen, only while a change is due. */
export function OilDueBar() {
  const { can } = useSession()
  const hasFeature = useHasFeature()
  return can('compliance.record') && hasFeature('compliance') ? <Due /> : null
}

function Due() {
  const t = useT('compliance')
  const list = useApi(complianceApi.fryers, { live: ['compliance.checks', 'ordering'] })
  const due = list.data?.filter((f) => f.due) ?? []
  if (due.length === 0) return null
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 border-b border-line bg-warn-soft px-3 py-2"
    >
      <p className="text-xl font-bold">{t('oil_use.bar', { names: due.map((f) => f.name).join(', ') })}</p>
      <LinkButton to="/safety" size="lg" variant="secondary">
        {t('oil_use.open')}
      </LinkButton>
    </div>
  )
}
