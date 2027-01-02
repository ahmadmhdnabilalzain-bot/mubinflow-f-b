import { type ClashValue, type SyncConflict, syncApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, useErrorText, useToast } from '@/shared/ui'

/** Lists of fixed words whose names another module already has. */
const LIST_WORDS: Readonly<Record<string, string>> = {
  allergens: 'catalog:allergen',
  adds_allergens: 'catalog:allergen',
  removes_allergens: 'catalog:allergen',
  avoids: 'catalog:allergen',
  diets: 'catalog:diet',
  channels: 'catalog:channel',
}

function useWritten() {
  const t = useT('sync')
  const format = useFormat()
  return (column: string, v: ClashValue): string => {
    const raw = String(v.value ?? '')
    switch (v.kind) {
      case 'none':
        return t('clash.none')
      case 'gone':
        return t('clash.gone')
      case 'file':
        return t('clash.a_file')
      case 'money':
        return format.money(Number(v.value))
      case 'unit_cost':
        return format.money(Math.round(Number(v.value) / 10_000))
      case 'percent':
        return `${format.number(Number(v.value) / 100)}%`
      case 'number':
        return format.number(Number(v.value))
      case 'quantity':
        return format.qty(Number(v.value), v.unit ?? 'pc')
      case 'date':
        return format.date(raw)
      case 'datetime':
        return format.dateTime(raw)
      case 'yes_no':
        return t(v.value ? 'clash.yes' : 'clash.no')
      case 'word':
        return t(`value.${column}.${raw}`, { defaultValue: raw })
      case 'words': {
        const names = LIST_WORDS[column]
        return (v.items ?? [])
          .map((item) => (names ? t(`${names}.${item}`, { defaultValue: item }) : item))
          .join(t('stock:list.comma', { defaultValue: ', ' }))
      }
      default:
        return raw
    }
  }
}

function Clash({ clash }: { clash: SyncConflict }) {
  const t = useT('sync')
  const format = useFormat()
  const written = useWritten()
  const local = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('sync')
  const refreshes = [syncApi.listConflicts]
  const done = useAction(syncApi.resolveConflict, { refreshes })
  const use = useAction(syncApi.useConflict, { refreshes, onDone: () => toast('done', t('clash.used')) })
  const both = clash.reason === 'both_changed'
  const kind = t(`table.${clash.tableName}`, { defaultValue: t('clash.unnamed') })
  const thing = local({ name: clash.thing, nameAr: clash.thingAr })
  return (
    <Card title={thing ? `${kind}: ${thing}` : kind}>
      {!both && <p className="mb-2 text-warn">{t(`clash.${clash.reason}`)}</p>}
      {clash.hidden && <p className="mb-2 text-ink-soft">{t('clash.secret')}</p>}
      <div className={both ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3'}>
        {clash.sides.map((side) => (
          <section key={side.side} className="grid content-start gap-2 rounded-card border border-line p-3">
            <p className="text-sm text-ink-soft">
              {t('clash.by', {
                where: side.venue ? t('clash.venue', { name: side.venue }) : t('clash.cloud'),
                who: side.by ?? t('clash.someone'),
                when: side.at ? format.dateTime(side.at) : '',
              })}
            </p>
            <dl className="grid gap-1.5">
              {clash.fields.map((field) => (
                <div key={field.column}>
                  <dt className="text-sm text-ink-soft">
                    {t(`field.${field.column}`, { defaultValue: field.column })}
                  </dt>
                  <dd className="flex flex-wrap items-center gap-2 break-words">
                    <bdi className="font-medium">{written(field.column, field[side.side])}</bdi>
                    {both && field.now === side.side && <Badge tone="good">{t('clash.now')}</Badge>}
                  </dd>
                </div>
              ))}
            </dl>
            {side.usable && (
              <Button
                variant="secondary"
                busy={use.isPending && use.variables?.body?.side === side.side}
                onClick={() => use.mutate({ params: { id: clash.id }, body: { side: side.side } })}
              >
                {t('clash.use')}
              </Button>
            )}
          </section>
        ))}
      </div>
      {both && clash.fields.length > 0 && !clash.sides.some((s) => s.usable) && (
        <p className="mt-2 text-sm text-ink-soft">{t('clash.own_page')}</p>
      )}
      {use.error && (
        <p role="alert" className="mt-2 text-danger">
          {errorText(use.error)}
        </p>
      )}
      {/* A duplicate goes away by itself once it is solved. */}
      {clash.reason !== 'duplicate' && (
        <Button
          variant="quiet"
          size="sm"
          className="mt-2"
          busy={done.isPending}
          onClick={() => done.mutate({ params: { id: clash.id } })}
        >
          {t('clash.seen')}
        </Button>
      )}
    </Card>
  )
}

/** Changes made in the cloud and in the venue at the same time. The later one counts; either can be chosen. */
export function ClashedChanges() {
  const t = useT('sync')
  const conflicts = useApi(syncApi.listConflicts, { live: ['sync'] })
  if (!conflicts.data?.length) return null
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">{t('clash.title')}</h2>
      <p className="mt-1 mb-4 max-w-2xl text-ink-soft">{t('clash.intro')}</p>
      <div className="grid gap-3">
        {conflicts.data.map((clash) => (
          <Clash key={clash.id} clash={clash} />
        ))}
      </div>
    </section>
  )
}
