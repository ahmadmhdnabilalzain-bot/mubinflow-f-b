import { catalogApi, englishName, MenuInput, type MenuSummary } from '@mubinflow/contracts'
import { Controller } from 'react-hook-form'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  ChipGroup,
  Dialog,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useMenuOptions } from './options.ts'
import { ScheduleFields } from './schedule-fields.tsx'

/** Starts a menu, or changes where and when one is used. */
export function MenuDialog({
  menu,
  onClose,
  onCreated,
}: {
  menu: MenuSummary | null
  onClose: () => void
  onCreated?: (id: string) => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { me } = useSession()
  const options = useMenuOptions()
  const create = useAction(catalogApi.createMenu, {
    refreshes: [catalogApi.listMenus],
    onDone: ({ id }) => {
      onClose()
      onCreated?.(id)
    },
  })
  const update = useAction(catalogApi.updateMenu, {
    refreshes: [catalogApi.listMenus, catalogApi.getMenu, catalogApi.checkMenu],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const form = useZodForm(MenuInput, 'catalog', {
    brandId: menu?.brandId ?? me.brands[0]?.id ?? '',
    name: menu ? englishName(menu) : '',
    nameAr: menu?.nameAr ?? '',
    channels: menu?.channels ?? [],
    branchIds: menu?.branchIds ?? null,
    schedule: menu?.schedule ?? null,
  })
  const { errors } = form.formState
  const error = create.error ?? update.error
  const submit = form.handleSubmit((body) =>
    menu ? update.mutate({ params: { id: menu.id }, body }) : create.mutate({ body }),
  )
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={menu ? t('menus.settings') : t('menus.new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={create.isPending || update.isPending} onClick={submit}>
            {menu ? t('common:save') : t('menus.create')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="grid gap-4">
        <TextField
          label={t('field.name')}
          dir="ltr"
          placeholder={t('menus.name_example')}
          error={errors.name?.message}
          {...form.register('name')}
        />
        <TextField label={t('field.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
        {me.brands.length > 1 && (
          <SelectField
            label={t('field.brand')}
            options={me.brands.map((b) => ({ value: b.id, label: localName(b) }))}
            {...form.register('brandId')}
          />
        )}
        {me.branches.length > 1 && (
          <Controller
            control={form.control}
            name="branchIds"
            render={({ field }) => (
              <div className="grid gap-3">
                <Toggle
                  label={t('menus.all_branches')}
                  checked={field.value === null}
                  onChange={(all) => field.onChange(all ? null : me.branches.map((b) => b.id))}
                />
                {field.value && (
                  <ChipGroup
                    label={t('menus.branches')}
                    options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.branchIds?.message}
                  />
                )}
              </div>
            )}
          />
        )}
        <Controller
          control={form.control}
          name="channels"
          render={({ field }) => (
            <div className="grid gap-1.5">
              <ChipGroup
                label={t('menus.channels')}
                options={options.channels}
                value={field.value}
                onChange={field.onChange}
              />
              <p className="text-sm text-ink-soft">{t('menus.channels_hint')}</p>
            </div>
          )}
        />
        <Controller
          control={form.control}
          name="schedule"
          render={({ field }) => (
            <ScheduleFields
              value={field.value ? { ...field.value, days: field.value.days ?? [] } : null}
              onChange={field.onChange}
            />
          )}
        />
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
