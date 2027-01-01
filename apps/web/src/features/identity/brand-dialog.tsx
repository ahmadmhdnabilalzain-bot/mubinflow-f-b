import { type Brand, BrandInput, identityApi } from '@mubinflow/contracts'
import { Controller } from 'react-hook-form'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import { Button, Dialog, ImageUpload, TextField, useErrorText, useToast } from '@/shared/ui'

/** Name, logo and colour that guests see on the menu and receipts. */
export function BrandDialog({ brand, onClose }: { brand: Brand; onClose: () => void }) {
  const t = useT('identity')
  const toast = useToast()
  const errorText = useErrorText('identity')
  const save = useAction(identityApi.saveBrand, {
    refreshes: [identityApi.me],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const form = useZodForm(BrandInput, 'identity', {
    name: brand.name,
    nameAr: brand.nameAr ?? '',
    logoFileId: brand.logoFileId,
    color: brand.color ?? '#0e6b56',
  })
  const submit = form.handleSubmit((body) => save.mutate({ params: { id: brand.id }, body }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={brand.name ? t('company.edit_brand') : t('company.add_brand')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={submit}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <form noValidate onSubmit={submit} className="grid gap-5">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <Controller
          control={form.control}
          name="logoFileId"
          render={({ field }) => (
            <ImageUpload label={t('brand.logo')} value={field.value ?? null} onChange={field.onChange} />
          )}
        />
        <TextField
          label={t('branch.name')}
          error={form.formState.errors.name?.message}
          {...form.register('name')}
        />
        <TextField label={t('branch.nameAr')} dir="rtl" lang="ar" {...form.register('nameAr')} />
        <TextField label={t('brand.color')} type="color" {...form.register('color')} />
      </form>
    </Dialog>
  )
}
