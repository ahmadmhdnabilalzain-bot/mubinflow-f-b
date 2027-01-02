import { type LibraryPrefill, libraryApi } from '@mubinflow/contracts'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Dialog, Loading, useErrorText } from '@/shared/ui'
import { DishSearch } from './dish-search.tsx'

/** Picks one dish to fill the item editor with. */
export function LibraryPicker({
  brandId,
  onClose,
  onPicked,
}: {
  brandId: string
  onClose: () => void
  onPicked: (dish: LibraryPrefill) => void
}) {
  const t = useT('library')
  const errorText = useErrorText('library')
  const prefill = useAction(libraryApi.prefill, {
    onDone: (dish) => {
      onPicked(dish)
      onClose()
    },
  })
  return (
    <Dialog open onClose={onClose} title={t('picker.title')} description={t('picker.body')} size="lg">
      {prefill.error && (
        <p role="alert" className="mb-3 text-danger">
          {errorText(prefill.error)}
        </p>
      )}
      {prefill.isPending ? (
        <Loading />
      ) : (
        <DishSearch
          brandId={brandId}
          chosen={new Set()}
          allowAdded
          onPick={(dish) => prefill.mutate({ body: { brandId, key: dish.key } })}
        />
      )}
    </Dialog>
  )
}
