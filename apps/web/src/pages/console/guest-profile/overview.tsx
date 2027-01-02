import type { GuestProfile } from '@mubinflow/contracts'
import type { ReactNode } from 'react'
import { useSession } from '@/entities/session'
import { FamilyCard } from '@/features/guests/family'
import { Names } from '@/features/guests/parts'
import { PromiseCard } from '@/features/guests/promises'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card, Stat } from '@/shared/ui'

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-line py-2 last:border-0">
    <dt className="text-ink-soft">{label}</dt>
    <dd className="text-end font-medium">{children}</dd>
  </div>
)

export function Overview({ guest }: { guest: GuestProfile }) {
  const t = useT('guests')
  const format = useFormat()
  const localName = useLocalName()
  const { lang } = useI18n()
  const { me } = useSession()
  const h = guest.habits
  const weekday =
    h.usualWeekday === null
      ? null
      : // 4 January 2026 was a Sunday.
        new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : 'en-AE', {
          weekday: 'long',
          timeZone: 'UTC',
        }).format(Date.UTC(2026, 0, 4 + h.usualWeekday))
  const hour =
    h.usualHour === null
      ? null
      : format.time(`2026-01-04T${String(h.usualHour).padStart(2, '0')}:00:00+04:00`)
  const branch = me.branches.find((b) => b.id === h.usualBranchId)
  const { birthday } = guest
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={t('stat.visits')}
          value={h.visits}
          note={h.firstVisit ? t('stat.first', { date: format.date(h.firstVisit) }) : undefined}
        />
        <Stat label={t('stat.monthly')} value={format.money(h.monthlyFils)} />
        <Stat
          label={t('stat.average')}
          value={format.money(h.averageFils)}
          note={`${t('stat.total')}: ${format.money(h.totalFils)}`}
        />
        <Stat
          label={t('stat.last')}
          value={h.lastVisit ? format.date(h.lastVisit) : t('never')}
          note={h.usualGapDays ? `${t('stat.gap')} ${t('stat.days', { count: h.usualGapDays })}` : undefined}
        />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <PromiseCard guestId={guest.id} />
        <FamilyCard guestId={guest.id} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('usual.title')}>
          {h.visits === 0 ? (
            <p className="text-ink-soft">{t('usual.none')}</p>
          ) : (
            <dl>
              {(['food', 'drinks'] as const).map(
                (kind) =>
                  h.favourites[kind].length > 0 && (
                    <Row key={kind} label={t(`usual.${kind}`)}>
                      {h.favourites[kind].slice(0, 3).map((f) => (
                        <span key={f.name} className="block">
                          {localName(f)}
                          {f.options.length > 0 && (
                            <span className="text-sm font-normal text-ink-soft">
                              {' '}
                              (<Names items={f.options} />)
                            </span>
                          )}
                        </span>
                      ))}
                    </Row>
                  ),
              )}
              {weekday && hour && (
                <Row label={t('usual.when')}>{t('usual.when_value', { day: weekday, time: hour })}</Row>
              )}
              {h.usualParty && <Row label={t('usual.party')}>{h.usualParty}</Row>}
              {branch && <Row label={t('usual.branch')}>{localName(branch)}</Row>}
              {h.channels.length > 0 && (
                <Row label={t('usual.channels')}>
                  {h.channels.map((c) => t(`channel.${c.channel}`)).join(lang === 'ar' ? '، ' : ', ')}
                </Row>
              )}
            </dl>
          )}
        </Card>
        <Card title={t('recent.title')}>
          {guest.recent.length === 0 ? (
            <p className="text-ink-soft">{t('recent.none')}</p>
          ) : (
            <ul>
              {guest.recent.map((visit) => (
                <li key={visit.invoiceId} className="border-b border-line py-2 last:border-0">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{format.dateTime(visit.at)}</span>
                    <span className="num">{format.money(visit.totalFils)}</span>
                  </div>
                  <p className="text-sm text-ink-soft">
                    <Names
                      items={visit.items.map((i) => ({
                        name: `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`,
                        nameAr: i.nameAr && `${i.nameAr}${i.qty > 1 ? ` ×${i.qty}` : ''}`,
                      }))}
                    />
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('details.title')}>
          <dl>
            {guest.note && <Row label={t('profile.note')}>{guest.note}</Row>}
            {guest.email && <Row label={t('form.email')}>{guest.email}</Row>}
            {birthday && (
              <Row label={t('details.birthday')}>
                <bdi dir="ltr">
                  {birthday.day}/{birthday.month}
                  {birthday.year ? `/${birthday.year}` : ''}
                </bdi>
              </Row>
            )}
            {guest.companyName && <Row label={t('form.company')}>{guest.companyName}</Row>}
            {guest.trn && <Row label={t('form.trn')}>{guest.trn}</Row>}
            <Row label={t('form.language')}>{guest.language === 'ar' ? 'العربية' : 'English'}</Row>
            <Row label={t('details.created')}>{format.date(guest.createdAt)}</Row>
          </dl>
        </Card>
      </div>
    </div>
  )
}
