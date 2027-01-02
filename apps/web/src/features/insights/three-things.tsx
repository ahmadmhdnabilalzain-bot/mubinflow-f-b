import { insightsApi, type TodayThing } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, LinkButton, useToast } from '@/shared/ui'

const REFRESHES = [insightsApi.today, insightsApi.home, insightsApi.suggestedActions]

/** The owner's five minutes: the three things with the most money behind them, each with what to do about it. */
export function ThreeThings({ branchId }: { branchId: string }) {
  const t = useT('insights')
  const query = useApi(insightsApi.today, {
    query: branchId ? { branchId } : {},
    live: ['tax', 'ordering', 'payments'],
    keepPrevious: true,
    every: 300_000,
  })
  const found = query.data
  // The rest of the home page must not wait for this, nor fail with it.
  if (!found || (found.things.length === 0 && found.more === 0)) return null
  return (
    <section aria-labelledby="three-title" data-testid="three-things" className="grid gap-2">
      <div>
        <h2 id="three-title" className="font-semibold">
          {t('three.title')}
        </h2>
        <p className="text-sm text-ink-soft">{t('three.intro')}</p>
      </div>
      <ol className="grid gap-2">
        {found.things.map((thing) => (
          <Thing key={thing.key} thing={thing} />
        ))}
      </ol>
      {found.more > 0 && <p className="text-sm text-ink-soft">{t('three.more', { count: found.more })}</p>}
    </section>
  )
}

function Thing({ thing }: { thing: TodayThing }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const { canForAll } = useSession()
  const options = { refreshes: REFRESHES, onDone: () => toast('done', t('three.done')) }
  const raise = useAction(insightsApi.raisePrice, options)
  const remove = useAction(insightsApi.takeOff, options)
  const later = useAction(insightsApi.putOffToday, { refreshes: [insightsApi.today] })

  const money = (key: string) => format.money(Number(thing.params[key] ?? 0))
  const words = {
    name: localName({ name: String(thing.params.name ?? ''), nameAr: String(thing.params.nameAr ?? '') }),
    from: money('from'),
    cost: money('cost'),
    time: String(thing.params.time ?? ''),
    job: thing.params.job ? t(`people:job.${thing.params.job}` as 'three.done') : '',
    price: format.money(thing.priceFils ?? 0),
    amount: format.money(thing.worthFils),
  }
  const text = (part: 'title' | 'body' | 'worth' | 'button') => t(`three.${thing.kind}.${part}`, words)

  const { menuItemId, priceFils } = thing
  const changes =
    menuItemId !== null &&
    (priceFils === null ? canForAll('catalog.manage_menu') : canForAll('catalog.manage_prices'))
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <h3 className="font-semibold">{text('title')}</h3>
      <p className="text-lg font-semibold num">{text('worth')}</p>
      <p className="text-sm text-ink-soft">{text('body')}</p>
      <div className="flex flex-wrap gap-2">
        {changes ? (
          <Button
            busy={raise.isPending || remove.isPending}
            onClick={() =>
              priceFils === null
                ? remove.mutate({ body: { menuItemId } })
                : raise.mutate({ body: { menuItemId, priceFils } })
            }
          >
            {text('button')}
          </Button>
        ) : (
          <LinkButton to={thing.link}>{menuItemId ? t('three.see_why') : text('button')}</LinkButton>
        )}
        <Button
          variant="secondary"
          busy={later.isPending}
          onClick={() => later.mutate({ body: { key: thing.key } })}
        >
          {t('three.later')}
        </Button>
      </div>
    </li>
  )
}
