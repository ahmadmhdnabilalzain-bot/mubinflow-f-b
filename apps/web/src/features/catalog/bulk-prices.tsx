import { type BulkPriceChange, catalogApi, type ItemType } from '@mubinflow/contracts'
import { parseAed } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  ChipGroup,
  SelectField,
  Table,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useMenuOptions } from './options.ts'
import { PRICE_REFRESHES } from './price-refreshes.ts'
import { NOW, useOnceOnly, useSayReplaced, type When, WhenFields, whenBody } from './when-fields.tsx'

const ROUNDING = [1, 25, 50, 100] as const

/** Raise or lower many prices. Nothing changes until the new prices have been seen and applied. */
export function BulkPrices() {
  const t = useT('catalog')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const options = useMenuOptions()
  const menus = useApi(catalogApi.listMenus)
  const [all, setAll] = useState(true)
  const [types, setTypes] = useState<string[]>([])
  const [menuId, setMenuId] = useState('')
  const [sections, setSections] = useState<string[]>([])
  const [direction, setDirection] = useState<'up' | 'down'>('up')
  const [kind, setKind] = useState<'percent' | 'amount'>('percent')
  const [amount, setAmount] = useState('')
  const [rounding, setRounding] = useState<(typeof ROUNDING)[number]>(25)
  const menu = useApi(catalogApi.getMenu, { params: { id: menuId }, enabled: menuId !== '' })
  const preview = useAction(catalogApi.previewPrices)
  const [when, setWhen] = useState<When>(NOW)
  const sayReplaced = useSayReplaced()
  const { onceOnly, plannedArrived } = useOnceOnly()
  const later = useAction(catalogApi.editItems, {
    refreshes: PRICE_REFRESHES,
    onDone: ({ changed, replaced }) => {
      sayReplaced(replaced)
      plannedArrived()
      toast('done', t('several.planned', { count: changed }))
      preview.reset()
      setAmount('')
    },
  })
  const apply = useAction(catalogApi.applyPrices, {
    refreshes: PRICE_REFRESHES,
    onDone: ({ changed }) => {
      toast('done', t('bulk.done', { count: changed }))
      preview.reset()
      setAmount('')
    },
  })

  const size = (() => {
    const text = amount.trim()
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return null
    // 7.5% is 750 basis points, AED 2.50 is 250 fils: both are the number times a hundred.
    const value = parseAed(text)
    return value > 0 && (kind === 'amount' || value <= 10_000) ? value : null
  })()
  const change: BulkPriceChange | null =
    size === null || (!all && types.length === 0 && sections.length === 0)
      ? null
      : {
          all,
          itemTypes: all ? [] : (types as ItemType[]),
          sectionIds: all ? [] : sections,
          itemIds: [],
          kind,
          value: direction === 'up' ? size : -size,
          roundToFils: rounding,
        }
  // A preview shown for other numbers is not applied.
  const shown = preview.data && JSON.stringify(preview.variables?.body) === JSON.stringify(change)
  const error = preview.error ?? apply.error ?? later.error
  const use = () => {
    const rows = preview.data ?? []
    if (!change) return
    if (!when.date) return apply.mutate({ body: { change, expected: rows } })
    // For later the prices that were seen are kept, dish by dish.
    later.mutate({
      body: onceOnly({
        itemIds: rows.map((r) => r.itemId),
        changes: { prices: Object.fromEntries(rows.map((r) => [r.itemId, r.newFils])) },
        ...whenBody(when),
      }),
    })
  }

  return (
    <div className="grid gap-5">
      <Card title={t('bulk.title')}>
        <div className="grid gap-4">
          <Toggle label={t('bulk.all')} checked={all} onChange={setAll} />
          {!all && (
            <>
              <ChipGroup
                label={t('offers.all_of_type')}
                options={options.types}
                value={types}
                onChange={setTypes}
              />
              <SelectField
                label={t('bulk.sections_of')}
                placeholder={t('bulk.pick_menu')}
                options={(menus.data ?? []).map((m) => ({ value: m.id, label: localName(m) }))}
                value={menuId}
                onChange={(e) => {
                  setMenuId(e.target.value)
                  setSections([])
                }}
              />
              {menu.data && menuId !== '' && (
                <ChipGroup
                  label={t('bulk.sections')}
                  options={menu.data.sections.map((s) => ({ value: s.id, label: localName(s) }))}
                  value={sections}
                  onChange={setSections}
                />
              )}
            </>
          )}
          <div className="grid gap-3 sm:grid-cols-4">
            <SelectField
              label={t('bulk.direction')}
              options={(['up', 'down'] as const).map((v) => ({ value: v, label: t(`bulk.${v}`) }))}
              value={direction}
              onChange={(e) => setDirection(e.target.value as 'up')}
            />
            <SelectField
              label={t('bulk.by')}
              options={(['percent', 'amount'] as const).map((v) => ({ value: v, label: t(`bulk.${v}`) }))}
              value={kind}
              onChange={(e) => setKind(e.target.value as 'percent')}
            />
            <TextField
              label={kind === 'percent' ? t('offers.percent') : t('offers.amount')}
              inputMode="decimal"
              dir="ltr"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <SelectField
              label={t('bulk.round')}
              options={ROUNDING.map((r) => ({ value: String(r), label: t(`bulk.round_${r}`) }))}
              value={String(rounding)}
              onChange={(e) => setRounding(Number(e.target.value) as 25)}
            />
          </div>
          <Button
            className="justify-self-start"
            disabled={!change}
            busy={preview.isPending}
            onClick={() => change && preview.mutate({ body: change })}
          >
            {t('bulk.preview')}
          </Button>
          {error && (
            <p role="alert" className="text-danger">
              {errorText(error)}
            </p>
          )}
        </div>
      </Card>
      {shown && preview.data && (
        <div className="grid gap-3">
          <p className="text-ink-soft">{t('bulk.not_these')}</p>
          {preview.data.length === 0 ? (
            <p>{t('bulk.nothing')}</p>
          ) : (
            <>
              <Table
                caption={t('bulk.preview')}
                rows={preview.data}
                rowKey={(r) => r.itemId}
                columns={[
                  { key: 'name', header: t('field.item'), cell: localName },
                  { key: 'old', header: t('bulk.old'), align: 'end', cell: (r) => format.money(r.oldFils) },
                  { key: 'new', header: t('bulk.new'), align: 'end', cell: (r) => format.money(r.newFils) },
                ]}
              />
              <div className="sm:max-w-md">
                <WhenFields value={when} onChange={setWhen} />
              </div>
              <Button className="justify-self-start" busy={apply.isPending || later.isPending} onClick={use}>
                {when.date
                  ? t('several.plan', { count: preview.data.length })
                  : t('bulk.apply', { count: preview.data.length })}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
