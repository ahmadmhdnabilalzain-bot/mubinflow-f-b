import { insightsApi } from '@mubinflow/contracts'
import { Trophy } from 'lucide-react'
import { useHasFeature } from '@/entities/account'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card } from '@/shared/ui'

/** On the person's own page: what is being run, the places, and their own figure. */
export function MyContests() {
  const has = useHasFeature()
  return has('reports') ? <List /> : null
}

function List() {
  const t = useT('insights')
  const format = useFormat()
  const local = useLocalName()
  const query = useApi(insightsApi.myContests, { every: 60_000 })
  return (
    <>
      {query.data?.map((contest) => {
        const score = (value: number) =>
          contest.metric === 'sales'
            ? format.money(value)
            : t('contest.portions', { count: format.number(value) })
        return (
          <Card key={contest.id}>
            <section aria-label={contest.name} className="grid gap-2">
              <h2 className="text-lg font-semibold">
                <bdi>{contest.name}</bdi>
              </h2>
              <p className="flex items-center gap-2">
                <Trophy className="size-4" aria-hidden /> <bdi>{contest.prize}</bdi>
              </p>
              <p className="text-sm text-ink-soft">
                {t(`contest.state.${contest.state}`)} ·{' '}
                {t('contest.until', { date: format.date(contest.endsOn) })}
              </p>
              <p className="font-medium">
                {contest.mine
                  ? t('contest.my_place', { place: contest.mine.place, score: score(contest.mine.score) })
                  : t('contest.nothing_yet')}
              </p>
              <ol className="grid gap-1 text-sm">
                {contest.places.map((p) => (
                  <li key={`${p.place}-${p.name}`} className="flex justify-between gap-4">
                    <span>
                      {p.place}. <bdi>{local(p)}</bdi>
                    </span>
                    {p.score !== null && <span className="num">{score(p.score)}</span>}
                  </li>
                ))}
              </ol>
            </section>
          </Card>
        )
      })}
    </>
  )
}
