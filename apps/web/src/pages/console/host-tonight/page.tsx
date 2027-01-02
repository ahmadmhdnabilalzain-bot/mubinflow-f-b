import { reservationsApi, type TeamBriefing } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Card, EmptyState, PageHeader, PrintButton, QueryView } from '@/shared/ui'

function Party({ party }: { party: TeamBriefing['parties'][number] }) {
  const t = useT('reservations')
  const format = useFormat()
  const words = useT('ordering')
  return (
    <Card>
      <div className="grid gap-2" data-testid="briefing-party">
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="num text-lg font-semibold">
            {party.time}
          </bdi>
          <strong className="text-lg">{party.name}</strong>
          <span>{t('tonight.people', { count: party.partySize })}</span>
          {party.tables.length > 0 && <span>{t('tonight.table', { names: party.tables.join(', ') })}</span>}
          {party.vip && <Badge tone="info">{t('tonight.vip')}</Badge>}
          {party.visits > 1 && <Badge tone="good">{t('tonight.regular', { count: party.visits })}</Badge>}
          {party.occasion && <Badge tone="info">{t(`occasion.${party.occasion}`)}</Badge>}
        </div>
        {party.blocked && <p className="font-semibold text-danger">{t('tonight.blocked')}</p>}
        {party.allergies.length > 0 && (
          <p className="font-semibold text-danger">
            {t('tonight.allergy', {
              names: party.allergies.map((a) => words(`allergen.${a}`)).join(', '),
            })}
          </p>
        )}
        {party.avoids.length > 0 && <p>{t('tonight.avoids', { names: party.avoids.join(', ') })}</p>}
        {party.allergyNotes.map((note) => (
          <p key={note} dir="auto" className="text-danger">
            {note}
          </p>
        ))}
        {[party.notes, party.guestNote].filter(Boolean).map((note) => (
          <p key={note} dir="auto">
            {note}
          </p>
        ))}
        {party.complaint && (
          <p className="text-warn">
            {t('tonight.complaint', {
              day: format.date(party.complaint.at.slice(0, 10)),
              rating: party.complaint.rating,
            })}{' '}
            <bdi>{party.complaint.comment}</bdi>
          </p>
        )}
      </div>
    </Card>
  )
}

export default function TonightPage() {
  const t = useT('reservations')
  const format = useFormat()
  const briefing = useApi(reservationsApi.briefing, { live: ['reservations'] })
  return (
    <>
      <PageHeader title={t('tonight.title')} intro={t('tonight.intro')} actions={<PrintButton />} />
      <QueryView query={briefing}>
        {(data) =>
          data.parties.length === 0 ? (
            <EmptyState title={t('tonight.empty')} body={t('tonight.intro')} />
          ) : (
            <div className="grid gap-3">
              <p className="font-medium">
                {format.date(data.day)} ·{' '}
                {t('tonight.total', {
                  parties: data.parties.length,
                  guests: data.parties.reduce((sum, p) => sum + p.partySize, 0),
                })}
              </p>
              {data.parties.map((p) => (
                <Party key={p.id} party={p} />
              ))}
            </div>
          )
        }
      </QueryView>
    </>
  )
}
