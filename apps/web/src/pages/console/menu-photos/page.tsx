import { catalogApi, libraryApi } from '@mubinflow/contracts'
import { ImagePlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSession } from '@/entities/session'
import { uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Card, LinkButton, Loading, PageHeader, SelectField, useErrorText } from '@/shared/ui'

interface Photo {
  file: File
  preview: string
  itemId: string
}

/** Many photos at once, matched to dishes by their file names. */
export default function MenuPhotosPage() {
  const t = useT('library')
  const localName = useLocalName()
  const errorText = useErrorText('library')
  const { me } = useSession()
  const [brandId, setBrand] = useState(me.brands[0]?.id ?? '')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [done, setDone] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<unknown>(null)
  const items = useApi(catalogApi.listItems, { live: ['catalog'] })
  const own = useMemo(
    () =>
      (items.data ?? [])
        .filter((i) => i.brandId === brandId && i.status === 'active')
        .sort((a, b) => localName(a).localeCompare(localName(b))),
    [items.data, brandId, localName],
  )
  const match = useAction(libraryApi.matchPhotos)
  const apply = useAction(libraryApi.applyPhotos, { refreshes: [catalogApi.listItems, catalogApi.getMenu] })
  // The previews are pictures held in the browser, given back when they are no longer shown.
  useEffect(
    () => () => {
      for (const p of photos) URL.revokeObjectURL(p.preview)
    },
    [photos],
  )

  const choose = async (files: File[]) => {
    const taken = files.slice(0, 100)
    if (taken.length === 0) return
    setDone(null)
    setFailed(null)
    try {
      const found = await match.mutateAsync({ body: { brandId, names: taken.map((f) => f.name) } })
      setPhotos(
        taken.map((file, at) => ({
          file,
          preview: URL.createObjectURL(file),
          itemId: found[at]?.itemId ?? '',
        })),
      )
    } catch (error) {
      setFailed(error)
    }
  }
  const ready = photos.filter((p) => p.itemId)
  const twice = new Set(ready.map((p) => p.itemId)).size < ready.length

  const save = async () => {
    setBusy(true)
    setFailed(null)
    try {
      const uploaded: { itemId: string; fileId: string }[] = []
      // One after another: a phone on venue Wi-Fi copes with that.
      for (const photo of ready) {
        const { id } = await uploadFile(photo.file, { isPublic: true })
        uploaded.push({ itemId: photo.itemId, fileId: id })
      }
      const { applied } = await apply.mutateAsync({ body: { photos: uploaded } })
      setPhotos([])
      setDone(applied)
    } catch (error) {
      setFailed(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title={t('photos.title')} intro={t('photos.intro')} />
      <div className="grid gap-4">
        {me.brands.length > 1 && (
          <SelectField
            className="max-w-xs"
            label={t('brand')}
            value={brandId}
            onChange={(e) => {
              setBrand(e.target.value)
              setPhotos([])
            }}
            options={me.brands.map((b) => ({ value: b.id, label: localName(b) }))}
          />
        )}
        {done !== null && (
          <Card>
            <div className="grid justify-items-start gap-3" role="status">
              <p className="text-lg font-semibold">{t('photos.done', { count: done })}</p>
              <LinkButton to="/menu/items">{t('photos.see')}</LinkButton>
            </div>
          </Card>
        )}
        <label className="grid cursor-pointer justify-items-center gap-2 rounded-card border border-dashed border-line bg-surface px-6 py-8 text-center focus-within:outline-3 focus-within:outline-brand hover:bg-sunken">
          <ImagePlus className="size-8 text-ink-soft" aria-hidden />
          <span className="font-medium">{done === null ? t('photos.choose') : t('photos.more')}</span>
          <span className="text-sm text-ink-soft">{t('photos.choose_hint')}</span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            aria-label={t('photos.choose')}
            onChange={(e) => {
              choose([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </label>
        {(match.isPending || items.isPending) && <Loading />}
        {photos.length > 0 && (
          <>
            <ul className="grid gap-3 lg:grid-cols-2">
              {photos.map((photo, at) => (
                <li
                  key={photo.preview}
                  className="flex items-center gap-3 rounded-card border border-line bg-surface p-3"
                >
                  <img src={photo.preview} alt="" className="size-20 shrink-0 rounded-control object-cover" />
                  <SelectField
                    className="min-w-0 flex-1"
                    label={t('photos.dish', { file: photo.file.name })}
                    value={photo.itemId}
                    onChange={(e) =>
                      setPhotos(photos.map((p, i) => (i === at ? { ...p, itemId: e.target.value } : p)))
                    }
                    options={[
                      { value: '', label: t('photos.none') },
                      ...own.map((i) => ({
                        value: i.id,
                        label: i.picture ? t('photos.has_photo', { name: localName(i) }) : localName(i),
                      })),
                    ]}
                  />
                </li>
              ))}
            </ul>
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-line bg-canvas py-3">
              <Button size="lg" busy={busy} disabled={ready.length === 0 || twice} onClick={save}>
                {t('photos.save', { count: ready.length })}
              </Button>
              <p role="status" className="text-sm text-ink-soft">
                {twice
                  ? t('photos.twice')
                  : photos.length > ready.length
                    ? t('photos.unmatched', { count: photos.length - ready.length })
                    : ''}
              </p>
            </div>
          </>
        )}
        {failed !== null && (
          <p role="alert" className="text-danger">
            {errorText(failed)}
          </p>
        )}
      </div>
    </>
  )
}
