import { PageSource, type PageStep, type PublicPage, publicPageApi } from '@mubinflow/contracts'
import { Bike, type LucideIcon, MessageCircle, Phone, ShoppingBag, UtensilsCrossed } from 'lucide-react'
import { useCallback, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useApi } from '@/shared/api'
import { call, fileUrl } from '@/shared/api/client'
import { useI18n, useT } from '@/shared/i18n'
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
  if (page.error) {
    return (
      <GuestShell>
        <EmptyState title={t('guest.gone')} />
      </GuestShell>
    )
  }
  return <GuestShell>{page.data ? <Venue page={page.data} onChoose={count} /> : <Loading />}</GuestShell>
}

function Venue({ page, onChoose }: { page: PublicPage; onChoose: (step: PageStep) => void }) {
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
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        {page.whatsapp && (
          <Contact href={`https://wa.me/${page.whatsapp}`} icon={MessageCircle} label={t('guest.chat')} />
        )}
        {page.phone && (
          <Contact href={`tel:${page.phone.replace(/[^+\d]/g, '')}`} icon={Phone} label={t('guest.call')} />
        )}
      </div>
      {about && (
        <p className="mt-6 whitespace-pre-line text-center text-ink-soft">
          <bdi>{about}</bdi>
        </p>
      )}
    </BrandArea>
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
