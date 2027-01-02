import { peopleApi, type MyTips as Tips } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card, QueryView } from '@/shared/ui'
import { useDuration } from './common.tsx'

function Branch({ tips, branch, named }: { tips: Tips; branch: Tips['branches'][number]; named: boolean }) {
  const t = useT('people')
  const format = useFormat()
  const duration = useDuration()
  const localName = useLocalName()
  const line = (label: string, value: string) => (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="num text-end">{value}</dd>
    </div>
  )
  return (
    <div className="grid gap-2" data-testid="my-tips">
      {named && <p className="font-semibold">{localName(branch)}</p>}
      <dl className="grid gap-1">
        {line(t('tips.collected'), format.money(branch.tipsFils))}
        {tips.serviceShareBp > 0 && line(t('tips.service'), format.money(branch.serviceShareFils))}
        {line(t('tips.myHours'), duration(branch.myMinutes))}
        {line(t('tips.allHours'), duration(branch.totalMinutes))}
        {line(t('tips.people'), String(branch.people))}
        {tips.shareBy === 'points' && line(t('tips.points'), String(branch.myPoints))}
      </dl>
      <dl className="grid gap-1 border-line border-t pt-2 text-lg font-semibold">
        {tips.tipsInPayroll && line(t('tips.mine'), format.money(branch.myTipsFils))}
        {tips.serviceShareBp > 0 && line(t('tips.myService'), format.money(branch.myServiceFils))}
      </dl>
    </div>
  )
}

/** How this month's tips and service charge are split, and this person's part so far. */
export function MyTips() {
  const t = useT('people')
  const tips = useApi(peopleApi.myTips, { live: ['people.rota'] })
  return (
    <QueryView query={tips}>
      {(data) => {
        // Where nothing is split here there is nothing to show but that.
        const nothing = !data.tipsInPayroll && data.serviceShareBp === 0
        return (
          <Card title={t('tips.title')}>
            <div className="grid gap-4">
              {!data.tipsInPayroll && <p>{t('tips.onTheDay')}</p>}
              {!nothing && (
                <>
                  <p>{t(`tips.how.${data.shareBy}`)}</p>
                  {data.branches.map((b) => (
                    <Branch key={b.branchId} tips={data} branch={b} named={data.branches.length > 1} />
                  ))}
                  <p className="text-sm text-ink-soft">{t('tips.soFar')}</p>
                </>
              )}
            </div>
          </Card>
        )
      }}
    </QueryView>
  )
}
