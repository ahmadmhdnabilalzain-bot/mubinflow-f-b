import { catalogApi, englishName, type MenuDetail } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { SubgroupsField } from '@/features/catalog/subgroups-field'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Dialog, ImageUpload, SelectField, TextField, useErrorText } from '@/shared/ui'

type Section = MenuDetail['sections'][number]

const LAYOUTS = ['list', 'grid', 'framed'] as const

/** A section's name and how it is set out on the menu. */
export function SectionDialog({
  menuId,
  section,
  refreshes,
  onClose,
}: {
  menuId: string
  section: Section | null
  refreshes: Parameters<typeof useAction>[1] extends { refreshes?: infer R } | undefined ? R : never
  onClose: () => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const errorText = useErrorText('catalog')
  const groups = useApi(catalogApi.listGroups)
  const [form, setForm] = useState({
    name: section ? englishName(section) : '',
    nameAr: section?.nameAr ?? '',
    note: section?.note ?? '',
    noteAr: section?.noteAr ?? '',
    layout: section?.layout ?? 'list',
    addGroupId: section?.addGroupId ?? null,
    pictureFileId: section?.pictureFileId ?? null,
    featuredItemId: section?.featuredItemId ?? null,
    subgroups: section?.subgroups ?? [],
  })
  const set = (part: Partial<typeof form>) => setForm({ ...form, ...part })
  const create = useAction(catalogApi.createSection, { refreshes, onDone: onClose })
  const update = useAction(catalogApi.updateSection, { refreshes, onDone: onClose })
  const error = create.error ?? update.error
  const named = Boolean(form.name.trim() || form.nameAr.trim())
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!named) return
    // A heading nobody named is not kept.
    const body = { ...form, subgroups: form.subgroups.filter((g) => g.name.trim()) }
    if (section) update.mutate({ params: { id: section.id }, body })
    else create.mutate({ params: { id: menuId }, body })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={section ? t('sections.edit') : t('sections.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button disabled={!named} busy={create.isPending || update.isPending} onClick={() => submit()}>
            {t('sections.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('field.name')}
          dir="ltr"
          placeholder={t('sections.example')}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <TextField
          label={t('field.nameAr')}
          dir="rtl"
          lang="ar"
          value={form.nameAr}
          onChange={(e) => set({ nameAr: e.target.value })}
        />
        <TextField
          label={t('sections.note')}
          hint={t('sections.note_hint')}
          dir="ltr"
          maxLength={200}
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
        />
        <TextField
          label={t('sections.note_ar')}
          dir="rtl"
          lang="ar"
          maxLength={200}
          value={form.noteAr}
          onChange={(e) => set({ noteAr: e.target.value })}
        />
        <SelectField
          label={t('sections.layout')}
          options={LAYOUTS.map((l) => ({ value: l, label: t(`sections.layout_${l}`) }))}
          value={form.layout}
          onChange={(e) => set({ layout: e.target.value as (typeof LAYOUTS)[number] })}
        />
        <SelectField
          label={t('sections.adds')}
          hint={t('sections.adds_hint')}
          placeholder={t('facts.none')}
          options={(groups.data ?? [])
            .filter((g) => g.kind === 'extra' || g.kind === 'choice')
            .map((g) => ({ value: g.id, label: localName(g) }))}
          value={form.addGroupId ?? ''}
          onChange={(e) => set({ addGroupId: e.target.value || null })}
        />
        {section && section.items.length > 0 && (
          <SelectField
            label={t('sections.featured')}
            hint={t('sections.featured_hint')}
            placeholder={t('facts.none')}
            options={section.items.map((i) => ({ value: i.id, label: localName(i) }))}
            value={form.featuredItemId ?? ''}
            onChange={(e) => set({ featuredItemId: e.target.value || null })}
          />
        )}
        {section && section.items.length > 0 && (
          <SubgroupsField
            items={section.items}
            value={form.subgroups}
            onChange={(subgroups) => set({ subgroups })}
          />
        )}
        <div className="grid gap-1">
          <ImageUpload
            label={t('sections.picture')}
            value={form.pictureFileId}
            onChange={(pictureFileId) => set({ pictureFileId })}
          />
          <p className="text-sm text-ink-soft">{t('sections.picture_hint')}</p>
        </div>
        <button type="submit" hidden>
          {t('sections.save')}
        </button>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
