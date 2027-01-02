import { catalogApi, type WaitingDish } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { Badge, Button, Card, CheckboxField, useErrorText, useToast } from '@/shared/ui'

/**
 * Dishes brought in from a file that are not on the selling menu yet, because somebody has to check their allergens
 * first. One press confirms all that are ticked. Shows nothing when nothing waits.
 */
export function WaitingDishes() {
  const { can } = useSession()
  return can('catalog.manage_menu') ? <Waiting /> : null
}

function Waiting() {
  const t = useT('catalog')
  const { lang } = useI18n()
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const waiting = useApi(catalogApi.waitingDishes, { live: ['catalog'] })
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [checked, setChecked] = useState(false)
  const confirm = useAction(catalogApi.confirmDishes, {
    refreshes: [catalogApi.waitingDishes, catalogApi.listItems, catalogApi.listMenus, catalogApi.getMenu],
    onDone: () => setChecked(false),
  })
  const dishes = waiting.data ?? []
  const chosen = dishes.filter((d) => !left.has(d.id))
  if (dishes.length === 0) return null
  const holds = (d: WaitingDish) =>
    d.allergens.length
      ? d.allergens.map((a) => t(`allergen.${a}`)).join(lang === 'ar' ? '، ' : ', ')
      : t('waiting.no_allergens')
  return (
    <Card title={t('waiting.title', { count: dishes.length })}>
      <div className="grid gap-3">
        <p>{t('waiting.why')}</p>
        <ul className="grid max-h-96 gap-2 overflow-y-auto">
          {dishes.map((d) => (
            <li key={d.id} className="grid gap-1 rounded-card border border-line p-3">
              <CheckboxField
                label={name({ name: d.name, nameAr: d.nameAr })}
                checked={!left.has(d.id)}
                onChange={(on) =>
                  setLeft((now) => {
                    const next = new Set(now)
                    if (on) next.delete(d.id)
                    else next.add(d.id)
                    return next
                  })
                }
              />
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
                <span>{t('waiting.where', { menu: d.menuName, section: d.section })}</span>
                <span>{holds(d)}</span>
                {d.containsPork && <Badge tone="warn">{t('waiting.pork')}</Badge>}
                {d.containsAlcohol && <Badge tone="warn">{t('waiting.alcohol')}</Badge>}
              </p>
            </li>
          ))}
        </ul>
        <CheckboxField label={t('waiting.read')} checked={checked} onChange={setChecked} />
        <Button
          className="justify-self-start"
          busy={confirm.isPending}
          disabled={!checked || chosen.length === 0}
          onClick={() =>
            confirm.mutate(
              { body: { ids: chosen.map((d) => d.id) } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('waiting.confirm', { count: chosen.length })}
        </Button>
        {confirm.data && confirm.data.refused.length > 0 && (
          <ul className="grid gap-1 text-warn" role="alert">
            {confirm.data.refused.map((r) => (
              <li key={r.name}>
                {r.name}:{' '}
                {r.code.startsWith('publish_') ? t(`check.${r.code.slice(8)}`, { date: '' }) : r.code}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
