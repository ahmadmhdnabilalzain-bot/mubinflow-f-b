import { type AppMenuItem, channelsApi, type DeliveryAppAccount } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { MatchDialog } from '@/features/channels/match-dialog'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  useErrorText,
  useToast,
} from '@/shared/ui'

export function MenuTab() {
  const t = useT('channels')
  const apps = useApi(channelsApi.apps)
  const [picked, setPicked] = useState('')
  return (
    <QueryView query={apps}>
      {({ apps }) => {
        const live = apps.filter((a) => !a.archived)
        const app = live.find((a) => a.id === picked) ?? live[0]
        if (!app) {
          return (
            <EmptyState
              title={t('none_apps')}
              body={t('none_apps_body')}
              action={<LinkButton to="/delivery-apps?tab=setup">{t('add_app')}</LinkButton>}
            />
          )
        }
        return (
          <div className="grid gap-4">
            <SelectField
              className="max-w-xs"
              label={t('menu.app')}
              value={app.id}
              onChange={(e) => setPicked(e.target.value)}
              options={live.map((a) => ({ value: a.id, label: a.name }))}
            />
            <AppMenuList key={app.id} app={app} />
          </div>
        )
      }}
    </QueryView>
  )
}

function AppMenuList({ app }: { app: DeliveryAppAccount }) {
  const t = useT('channels')
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const { can } = useSession()
  const menu = useApi(channelsApi.menu, { params: { id: app.id }, live: ['channels'] })
  const [editing, setEditing] = useState<AppMenuItem | null>(null)
  const [matching, setMatching] = useState<{ sku: string; name: string } | null>(null)
  const send = useAction(channelsApi.sendMenu, { onDone: () => toast('done', t('menu.sent')) })
  const name = (i: AppMenuItem) => (lang === 'ar' && i.nameAr) || i.name
  const status = (i: AppMenuItem) =>
    i.notAllowed ? 'not_allowed' : i.leftOut ? 'left_out' : i.soldOut ? 'sold_out' : 'listed'
  return (
    <QueryView query={menu}>
      {({ items, unmatched, matches }) =>
        items.length === 0 ? (
          <EmptyState
            title={t('menu.empty')}
            action={
              can('catalog.manage_menu') ? (
                <LinkButton to="/menu">{t('menu.empty_action')}</LinkButton>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-4">
            <p className="text-ink-soft">{app.mode === 'by_hand' ? t('menu.by_hand') : t('menu.intro')}</p>
            <div className="flex flex-wrap gap-2">
              {app.mode !== 'by_hand' && can('channels.manage') && (
                <Button
                  busy={send.isPending}
                  onClick={() =>
                    send.mutate({ params: { id: app.id } }, { onError: (e) => toast('error', errorText(e)) })
                  }
                >
                  {t('menu.send')}
                </Button>
              )}
              <ExportButton
                fileName={`${app.name} - ${t('tab.menu')}`}
                rows={items.filter((i) => !i.leftOut && !i.notAllowed)}
                columns={[
                  { header: t('menu.section'), value: (i) => i.section },
                  { header: t('menu.item'), value: (i) => i.name, width: 30 },
                  { header: `${t('menu.item')} (ع)`, value: (i) => i.nameAr ?? '', width: 30 },
                  { header: t('menu.app_price'), kind: 'money', value: (i) => i.priceFils },
                ]}
              />
              <PrintButton />
            </div>
            {unmatched.length > 0 && (
              <section aria-label={t('menu.unmatched')} className="grid justify-items-start gap-2">
                <h3 className="font-semibold">{t('menu.unmatched')}</h3>
                {unmatched.map((u) => (
                  <Button
                    key={u.externalId}
                    variant="secondary"
                    onClick={() => setMatching({ sku: u.externalId, name: u.name })}
                  >
                    {t('which_dish', { name: u.name })}
                  </Button>
                ))}
              </section>
            )}
            {matches.length > 0 && (
              <section aria-labelledby="matched-names" className="grid gap-2">
                <h3 id="matched-names" className="font-semibold">
                  {t('menu.matched')}
                </h3>
                <div>
                  <ExportButton
                    fileName={`${app.name} - ${t('menu.matched')}`}
                    rows={matches}
                    columns={[
                      { header: t('menu.their_name'), value: (u) => u.name, width: 30 },
                      { header: t('menu.their_code'), value: (u) => u.externalId },
                      { header: t('menu.our_dish'), value: (u) => u.dish, width: 30 },
                    ]}
                  />
                </div>
                <Table
                  caption={t('menu.matched')}
                  rows={matches}
                  rowKey={(u) => u.externalId}
                  columns={[
                    { key: 'theirs', header: t('menu.their_name'), cell: (u) => u.name },
                    { key: 'ours', header: t('menu.our_dish'), cell: (u) => u.dish },
                  ]}
                />
              </section>
            )}
            <Table
              caption={t('tab.menu')}
              rows={items}
              rowKey={(i) => i.menuItemId}
              onOpen={can('channels.manage') ? setEditing : undefined}
              openLabel={(i) => t('menu.edit', { name: name(i) })}
              columns={[
                {
                  key: 'item',
                  header: t('menu.item'),
                  cell: (i) => (
                    <>
                      {name(i)}
                      {i.problems.length > 0 && (
                        <span className="block text-sm text-warn">
                          {i.problems.map((p) => t(`menu.problem.${p}`)).join(' · ')}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  key: 'usual',
                  header: t('menu.usual'),
                  align: 'end',
                  optional: true,
                  cell: (i) => format.money(i.basePriceFils),
                },
                {
                  key: 'price',
                  header: t('menu.app_price'),
                  align: 'end',
                  cell: (i) => format.money(i.priceFils),
                },
                {
                  key: 'status',
                  header: t('menu.status'),
                  cell: (i) => (
                    <Badge
                      tone={status(i) === 'listed' ? 'good' : status(i) === 'sold_out' ? 'warn' : 'neutral'}
                    >
                      {t(`menu.${status(i)}`)}
                    </Badge>
                  ),
                },
              ]}
            />
            {editing && (
              <ItemDialog
                appId={app.id}
                item={editing}
                title={name(editing)}
                onClose={() => setEditing(null)}
              />
            )}
            {matching && <MatchDialog appId={app.id} item={matching} onClose={() => setMatching(null)} />}
          </div>
        )
      }
    </QueryView>
  )
}

function ItemDialog({
  appId,
  item,
  title,
  onClose,
}: {
  appId: string
  item: AppMenuItem
  title: string
  onClose: () => void
}) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const [leftOut, setLeftOut] = useState(item.leftOut)
  const [price, setPrice] = useState(item.ownPriceFils)
  const save = useAction(channelsApi.setMenuItem, { refreshes: [channelsApi.menu], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      footer={
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              { params: { id: appId, itemId: item.menuItemId }, body: { leftOut, priceFils: price || null } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <MoneyField
          label={t('menu.own_price')}
          hint={t('menu.own_price_hint')}
          value={price}
          onChange={setPrice}
        />
        <CheckboxField label={t('menu.leave_out')} checked={leftOut} onChange={setLeftOut} />
      </div>
    </Dialog>
  )
}
