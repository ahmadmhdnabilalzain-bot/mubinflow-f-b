import { catalogApi, type SellableMenu, type Upsell } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  ChipGroup,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const MOST = 6
const REFRESH = [catalogApi.upsells, catalogApi.sellableMenu]

/** What the till offers after a dish or a category. Nothing until the owner chooses. */
export default function SuggestionsPage() {
  const t = useT('catalog')
  const rules = useApi(catalogApi.upsells, { live: ['catalog'] })
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  const [editing, setEditing] = useState<Upsell | 'new' | null>(null)
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('suggestions.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('nav.suggestions')} intro={t('suggestions.intro')} actions={add} />
      <QueryView query={rules}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('suggestions.empty')} body={t('suggestions.empty_body')} action={add} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((rule) => (
                <Rule key={rule.targetId} rule={rule} menu={menu.data} onEdit={() => setEditing(rule)} />
              ))}
            </div>
          )
        }
      </QueryView>
      {editing && menu.data && (
        <RuleDialog
          rule={editing === 'new' ? null : editing}
          menu={menu.data}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

function Rule({ rule, menu, onEdit }: { rule: Upsell; menu: SellableMenu | undefined; onEdit: () => void }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const names = rule.itemIds.flatMap((id) => {
    const item = menu?.items.find((i) => i.id === id)
    return item ? localName(item) : []
  })
  return (
    <Card
      title={t(`suggestions.after_${rule.targetKind}`, {
        name: localName({ name: rule.targetName, nameAr: rule.targetNameAr }),
      })}
      actions={
        <Button variant="quiet" size="sm" onClick={onEdit}>
          {t('common:edit')}
        </Button>
      }
    >
      <p className="text-ink-soft">{names.join(t('ordering:list_comma'))}</p>
    </Card>
  )
}

function RuleDialog({
  rule,
  menu,
  onClose,
}: {
  rule: Upsell | null
  menu: SellableMenu
  onClose: () => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const [target, setTarget] = useState(rule?.targetId ?? '')
  const [itemIds, setItemIds] = useState(rule?.itemIds ?? [])
  const save = useAction(catalogApi.saveUpsell, { refreshes: REFRESH, onDone: onClose })
  const sections = menu.menus.flatMap((m) => m.sections)
  const kind = sections.some((s) => s.id === target) ? 'section' : 'item'
  const targets = [
    ...sections.map((s) => ({ value: s.id, label: t('suggestions.after_section', { name: localName(s) }) })),
    ...menu.items.map((i) => ({ value: i.id, label: t('suggestions.after_item', { name: localName(i) }) })),
  ]
  const store = (ids: string[]) =>
    save.mutate(
      { params: { id: target }, body: { kind: rule?.targetKind ?? kind, itemIds: ids } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <Dialog
      open
      onClose={onClose}
      title={rule ? t('suggestions.edit') : t('suggestions.add')}
      footer={
        <>
          {rule && (
            <Button variant="quiet" className="me-auto" busy={save.isPending} onClick={() => store([])}>
              {t('suggestions.remove')}
            </Button>
          )}
          <Button
            busy={save.isPending}
            disabled={!target || itemIds.length === 0}
            onClick={() => store(itemIds)}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {!rule && (
          <SelectField
            label={t('suggestions.when')}
            value={target}
            placeholder={t('suggestions.choose')}
            onChange={(e) => setTarget(e.target.value)}
            options={targets}
          />
        )}
        <ChipGroup
          label={t('suggestions.offer', { count: MOST })}
          value={itemIds}
          onChange={setItemIds}
          options={menu.items
            .filter((i) => i.id !== target)
            .map((i) => ({
              value: i.id,
              label: localName(i),
              disabled: itemIds.length >= MOST && !itemIds.includes(i.id),
            }))}
        />
      </div>
    </Dialog>
  )
}
