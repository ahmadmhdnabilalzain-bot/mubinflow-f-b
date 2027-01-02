import {
  type PageExtra,
  type PagePart,
  PageSource,
  type PageStep,
  type PublicPage,
  publicPageApi,
  reservationsApi,
} from '@mubinflow/contracts'
import {
  Bike,
  Clock,
  Gift,
  Leaf,
  type LucideIcon,
  MessageCircle,
  PartyPopper,
  Phone,
  ShoppingBag,
  Ticket,
  UtensilsCrossed,
} from 'lucide-react'
import { Fragment, type ReactNode, useCallback, useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { arrivedBy, rememberedBookings } from '@/entities/guest-visit'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useApi } from '@/shared/api'
import { call, fileUrl } from '@/shared/api/client'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { BrandArea, EmptyState, Loading } from '@/shared/ui'

export default function VenuePage() {
  const t = useT('publicpage')
  const { slug = '' } = useParams()
  const page = useApi(publicPageApi.show, { params: { slug } })
  const source = PageSource.catch('direct').parse(useSearchParams()[0].get('from') ?? 'direct')
  const count = useCallback(
    (step: PageStep) =>
      // Counting must never stand in a guest's way.
      void call(publicPageApi.visit, { params: { slug }, body: { source, step }, keepalive: true }).catch(
        () => undefined,
      ),
    [slug, source],
  )
  const shown = page.data !== undefined
  useEffect(() => {
    if (shown) count('view')
  }, [shown, count])
  const branchId = page.data?.branchId
  useEffect(() => {
    if (branchId) arrivedBy({ slug, branchId, source })
  }, [slug, branchId, source])
  if (page.error) {
    return (
      <GuestShell>
        <EmptyState title={t('guest.gone')} />
      </GuestShell>
    )
  }
  return (
    <GuestShell>
      {page.data ? <Venue slug={slug} page={page.data} onChoose={count} /> : <Loading />}
    </GuestShell>
  )
}

function Venue({
  slug,
  page,
  onChoose,
}: {
  slug: string
  page: PublicPage
  onChoose: (step: PageStep) => void
}) {
  const t = useT('publicpage')
  const { lang } = useI18n()
  const pick = (en: string | null, ar: string | null) => (lang === 'ar' ? ar || en : en || ar) ?? ''
  const name = pick(page.name, page.nameAr)
  const headline = pick(page.headlineEn, page.headlineAr)
  const about = pick(page.aboutEn, page.aboutAr)
  const address = pick(page.address, page.addressAr)
  useEffect(() => {
    document.title = name
  }, [name])
  const choices = [
    { step: 'dine_in', on: page.dineIn, href: `/book/${page.branchId}`, icon: UtensilsCrossed },
    { step: 'delivery', on: page.delivery, href: `/order/${page.branchId}?way=delivery`, icon: Bike },
    { step: 'pickup', on: page.pickup, href: `/order/${page.branchId}?way=pickup`, icon: ShoppingBag },
  ] as const
  const offered = choices.filter((c) => c.on)
  const parts: Record<PagePart, ReactNode> = {
    choices: (
      <nav aria-label={t('guest.want')} className="mt-6 grid gap-3">
        {offered.map((c) => (
          // A plain link: the shop is an app of its own, and the way back works in every in-app browser.
          <a
            key={c.step}
            href={c.href}
            onClick={() => onChoose(c.step)}
            className="flex min-h-16 items-center gap-4 rounded-card border border-line bg-surface px-4 py-3"
          >
            <span className="rounded-control bg-brand p-3 text-on-brand">
              <c.icon className="size-6" aria-hidden />
            </span>
            <span>
              <span className="block text-lg font-semibold">{t(`guest.${c.step}`)}</span>
              <span className="block text-ink-soft">{t(`guest.${c.step}_hint`)}</span>
            </span>
          </a>
        ))}
        {offered.length === 0 && <EmptyState title={t('guest.nothing')} />}
      </nav>
    ),
    more: page.extras.length > 0 && (
      <ul className="mt-4 grid gap-2">
        {page.extras.map((extra) => {
          const { href, icon: Icon } = EXTRAS[extra]
          return (
            <li key={extra}>
              <a
                href={href(page.branchId)}
                className="flex min-h-12 items-center gap-3 rounded-card border border-line bg-surface px-4 py-2 font-medium"
              >
                <Icon className="size-5" aria-hidden />
                {t(`guest.extra.${extra}`)}
              </a>
            </li>
          )
        })}
      </ul>
    ),
    about: about && (
      <p className="mt-6 whitespace-pre-line text-center text-ink-soft">
        <bdi>{about}</bdi>
      </p>
    ),
    pictures: page.pictureFileIds.length > 0 && (
      <ul className="mt-6 grid grid-cols-2 gap-2">
        {page.pictureFileIds.map((id) => (
          <li key={id}>
            <img
              src={fileUrl(id, 320)}
              alt=""
              loading="lazy"
              className="aspect-square w-full rounded-card object-cover"
            />
          </li>
        ))}
      </ul>
    ),
    hours: page.hours.length > 0 && <Hours hours={page.hours} />,
    contact: (page.whatsapp || page.phone) && (
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        {page.whatsapp && (
          <Contact href={`https://wa.me/${page.whatsapp}`} icon={MessageCircle} label={t('guest.chat')} />
        )}
        {page.phone && (
          <Contact href={`tel:${page.phone.replace(/[^+\d]/g, '')}`} icon={Phone} label={t('guest.call')} />
        )}
      </div>
    ),
  }
  return (
    <BrandArea brand={page.brand}>
      {page.coverFileId && (
        <img
          src={fileUrl(page.coverFileId, 640)}
          alt=""
          className="mb-4 aspect-[2/1] w-full rounded-card object-cover"
        />
      )}
      <div className="text-center">
        <h1 className="text-2xl font-semibold">
          <bdi>{name}</bdi>
        </h1>
        <p className="text-ink-soft">
          <bdi>{[pick(page.branchName, page.branchNameAr), address].filter(Boolean).join(' · ')}</bdi>
        </p>
        {headline && (
          <p className="mt-3 text-lg font-medium">
            <bdi>{headline}</bdi>
          </p>
        )}
      </div>
      {page.order.map((part) => (
        <Fragment key={part}>{parts[part]}</Fragment>
      ))}
      <YourBookings branchId={page.branchId} />
      <a
        href={`/me/${slug}`}
        className="mt-4 flex min-h-12 items-center justify-center font-medium underline"
      >
        {t('guest.account')}
      </a>
    </BrandArea>
  )
}

const EXTRAS: Record<PageExtra, { icon: LucideIcon; href: (branchId: string) => string }> = {
  waitlist: { icon: Clock, href: (id) => `/book/${id}/wait` },
  tickets: { icon: Ticket, href: (id) => `/tickets/${id}` },
  gift_card: { icon: Gift, href: (id) => `/gift-card/${id}` },
  private_event: { icon: PartyPopper, href: (id) => `/events/${id}` },
  leftovers: { icon: Leaf, href: (id) => `/leftovers/${id}` },
}

function Hours({ hours }: { hours: PublicPage['hours'] }) {
  const t = useT('publicpage')
  const { lang } = useI18n()
  // 1 January 2023 was a Sunday, day 0.
  const day = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : 'en-AE', {
    weekday: 'short',
    timeZone: 'UTC',
  })
  const days = (of: number[]) =>
    of.length === 0 || of.length === 7
      ? t('guest.every_day')
      : of.map((d) => day.format(new Date(Date.UTC(2023, 0, 1 + d)))).join(lang === 'ar' ? '، ' : ', ')
  return (
    <section aria-label={t('guest.hours')} className="mt-6">
      <h2 className="mb-2 font-semibold">{t('guest.hours')}</h2>
      <ul className="grid gap-1">
        {hours.map((h) => (
          <li key={`${h.name} ${h.from} ${h.days.join()}`} className="flex flex-wrap justify-between gap-2">
            <span>
              <bdi>{lang === 'ar' ? h.nameAr || h.name : h.name}</bdi> · {days(h.days)}
            </span>
            <span dir="ltr" className="num">
              {h.from} – {h.to}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Bookings made in this browser, each with the guest's own page. Nothing made elsewhere shows without a code. */
function YourBookings({ branchId }: { branchId: string }) {
  const t = useT('publicpage')
  const [bookings] = useState(() => rememberedBookings().filter((b) => b.branchId === branchId))
  if (bookings.length === 0) return null
  return (
    <section aria-label={t('guest.yours')} className="mt-6">
      <h2 className="mb-2 font-semibold">{t('guest.yours')}</h2>
      <ul className="grid gap-2">
        {bookings.map((b) => (
          <Booking key={b.manageToken} token={b.manageToken} />
        ))}
      </ul>
    </section>
  )
}

function Booking({ token }: { token: string }) {
  const t = useT('publicpage')
  const tr = useT('reservations')
  const format = useFormat()
  const booking = useApi(reservationsApi.myBooking, { params: { token } })
  // A booking that is gone is simply not listed.
  if (!booking.data) return null
  const { at, partySize, status } = booking.data
  return (
    <li>
      <a
        href={`/book/manage/${token}`}
        className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface px-4 py-3"
      >
        <span>{t('guest.booking', { date: format.date(at), time: format.time(at), people: partySize })}</span>
        <span className="text-ink-soft">{tr(`status.${status}`)}</span>
      </a>
    </li>
  )
}

function Contact({ href, icon: Icon, label }: { href: string; icon: LucideIcon; label: string }) {
  return (
    <a
      href={href}
      className="inline-flex min-h-12 items-center gap-2 rounded-control border border-line bg-surface px-4 font-medium"
    >
      <Icon className="size-5" aria-hidden />
      {label}
    </a>
  )
}
