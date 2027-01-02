import { AreaInput, type FloorArea, floorApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, ConfirmDialog, Dialog, TextField, useErrorText } from '@/shared/ui'

export function AreaDialog({
  area,
  onClose,
  onSaved,
}: {
  area: FloorArea | null
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const localName = useLocalName()
  const [id] = useState(() => area?.id ?? newId())
  const [form, setForm] = useState({
    name: area?.name ?? '',
    nameAr: area?.nameAr ?? '',
    outdoor: area?.outdoor ?? false,
    licensed: area?.licensed ?? false,
    smoking: area?.smoking ?? false,
  })
  const [removing, setRemoving] = useState(false)
  const refreshes = [floorApi.getPlan, floorApi.listTables]
  const save = useAction(floorApi.saveArea, {
    refreshes,
    onDone: () => {
      onSaved(id)
      onClose()
    },
  })
  const remove = useAction(floorApi.removeArea, { refreshes, onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body = AreaInput.safeParse(form)
    if (body.success) save.mutate({ params: { id }, body: body.data })
  }
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={area ? t('area.edit') : t('area.add')}
        footer={
          <>
            {area && (
              <Button variant="quiet" className="me-auto" onClick={() => setRemoving(true)}>
                {t('area.remove')}
              </Button>
            )}
            <Button type="submit" form="area-form" busy={save.isPending} disabled={!form.name.trim()}>
              {t('common:save')}
            </Button>
          </>
        }
      >
        <form id="area-form" onSubmit={submit} className="grid gap-4">
          <TextField
            label={t('area.name')}
            value={form.name}
            error={save.error ? errorText(save.error) : undefined}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <TextField
            label={t('area.name_ar')}
            dir="rtl"
            lang="ar"
            value={form.nameAr}
            onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
          />
          <CheckboxField
            label={t('area.outdoor')}
            checked={form.outdoor}
            onChange={(outdoor) => setForm({ ...form, outdoor })}
          />
          <CheckboxField
            label={t('area.licensed')}
            checked={form.licensed}
            onChange={(licensed) => setForm({ ...form, licensed })}
          />
          <CheckboxField
            label={t('area.smoking')}
            checked={form.smoking}
            onChange={(smoking) => setForm({ ...form, smoking })}
          />
        </form>
      </Dialog>
      {area && (
        <ConfirmDialog
          open={removing}
          onClose={() => setRemoving(false)}
          onConfirm={() => remove.mutate({ params: { id: area.id } })}
          title={t('area.remove_title', { name: localName(area) })}
          body={t('area.remove_body')}
          action={t('area.remove')}
          busy={remove.isPending}
        />
      )}
    </>
  )
}
