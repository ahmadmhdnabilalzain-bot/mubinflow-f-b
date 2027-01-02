import { identityApi, type Notification } from '@mubinflow/contracts'
import { Bell } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { MONTH, useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Badge, Button, Dialog, EmptyState, QueryView } from '@/shared/ui'

const TONE = { info: 'info', warning: 'warn', critical: 'danger' } as const

const MOMENT = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/

/** Alert "stock.low_list" is written in the stock texts as "notice.low_list", with its params filled in. Moments read as dates. */
function useNoticeText() {
  const { translate } = useI18n()
  const format = useFormat()
  return (n: Notification) => {
    const [module = '', name = ''] = n.kind.split('.')
    const params = Object.entries(n.params as Record<string, string | number>).map(([key, value]) => [
      key,
      typeof value === 'string' && MOMENT.test(value)
        ? format.dateTime(value)
        : typeof value === 'string' && MONTH.test(value)
          ? format.month(value)
          : // Money travels as whole fils.
            typeof value === 'number' && key.endsWith('Fils')
            ? format.money(value)
            : value,
    ])
    return translate(module, `notice.${name}`, Object.fromEntries(params))
  }
}

export function NotificationBell() {
  const t = useT('common')
  const format = useFormat()
  const text = useNoticeText()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const query = useApi(identityApi.listNotifications, { query: {}, live: ['notifications'] })
  const read = useAction(identityApi.readNotifications, { refreshes: [identityApi.listNotifications] })
  const unread = query.data?.unread ?? 0

  const openNotice = (n: Notification) => {
    if (!n.read) read.mutate({ body: { ids: [n.id] } })
    if (n.link) {
      setOpen(false)
      navigate(n.link)
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={unread ? t('notifications.unread', { count: unread }) : t('notifications')}
        className="relative grid size-10 place-items-center rounded-control text-nav-ink hover:bg-white/10 hover:text-white"
      >
        <Bell className="size-5" aria-hidden />
        {unread > 0 && (
          <span
            dir="ltr"
            className="absolute start-1/2 top-0 min-w-4.5 rounded-full bg-[#f0b429] px-1 text-center text-[0.6875rem] leading-4.5 font-semibold text-black num"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('notifications')}
        kind="panel"
        footer={
          unread > 0 && (
            <Button
              variant="secondary"
              busy={read.isPending}
              onClick={() =>
                read.mutate({
                  body: { ids: (query.data?.items ?? []).filter((n) => !n.read).map((n) => n.id) },
                })
              }
            >
              {t('notifications.read_all')}
            </Button>
          )
        }
      >
        <QueryView query={query}>
          {({ items }) =>
            items.length === 0 ? (
              <EmptyState title={t('notifications.empty')} />
            ) : (
              <ul className="grid gap-2">
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openNotice(n)}
                      className={cx(
                        'grid w-full gap-1 rounded-card border border-line p-4 text-start hover:bg-sunken',
                        !n.read && 'bg-brand-soft/40 font-medium',
                      )}
                    >
                      <span>{text(n)}</span>
                      <span className="text-sm font-normal text-ink-soft">
                        {n.severity !== 'info' && <Badge tone={TONE[n.severity]}>!</Badge>}{' '}
                        {format.dateTime(n.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Dialog>
    </>
  )
}
