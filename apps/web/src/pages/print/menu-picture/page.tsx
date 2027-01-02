import { catalogApi, type PrintableMenu } from '@mubinflow/contracts'
import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { drawMenuPicture, picturePages, SHAPES, type Shape } from '@/features/catalog/menu-picture'
import { fileUrl, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, QueryView, SelectField } from '@/shared/ui'

export default function MenuPicturePage() {
  const { id = '' } = useParams()
  const menu = useApi(catalogApi.printableMenu, { params: { id } })
  return <QueryView query={menu}>{(data) => <Pictures menu={data} />}</QueryView>
}

function Pictures({ menu }: { menu: PrintableMenu }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const [at, setAt] = useState(0)
  const [shape, setShape] = useState<Shape>('square')
  const section = menu.sections[at]
  if (!section) return <p className="p-6">{t('picture_export.empty')}</p>
  const pages = picturePages(section.items, shape, Boolean(section.pictureFileId))
  return (
    <main className="mx-auto grid max-w-xl gap-4 p-4">
      <h1 className="text-2xl font-semibold">{t('picture_export.title')}</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={t('picture_export.section')}
          value={String(at)}
          onChange={(e) => setAt(Number(e.target.value))}
          options={menu.sections.map((s, i) => ({ value: String(i), label: localName(s) }))}
        />
        <SelectField
          label={t('picture_export.shape')}
          value={shape}
          onChange={(e) => setShape(e.target.value as Shape)}
          options={(Object.keys(SHAPES) as Shape[]).map((s) => ({
            value: s,
            label: t(`picture_export.${s}`),
          }))}
        />
      </div>
      {pages.map((dishes, page) => (
        // A picture is the dishes on it: the first of them names it.
        <Picture
          key={`${section.id}-${section.pork}-${shape}-${dishes[0]?.id}`}
          menu={menu}
          section={section}
          dishes={dishes}
          shape={shape}
          name={`${section.name}-${shape}${pages.length > 1 ? `-${page + 1}` : ''}.png`}
        />
      ))}
    </main>
  )
}

const load = (src: string | null) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    if (!src) return resolve(null)
    const image = new Image()
    image.onload = () => resolve(image)
    // A photo that cannot be read leaves its place out; the names and prices still come.
    image.onerror = () => resolve(null)
    image.src = src
  })

function Picture({
  menu,
  section,
  dishes,
  shape,
  name,
}: {
  menu: PrintableMenu
  section: PrintableMenu['sections'][number]
  dishes: PrintableMenu['sections'][number]['items']
  shape: Shape
  name: string
}) {
  const t = useT('catalog')
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [width, height] = SHAPES[shape]
  useEffect(() => {
    let gone = false
    const photo = section.pictureFileId ? `${fileUrl(section.pictureFileId, 1280)}&crop=wide` : null
    Promise.all([load(photo), load(menu.logoFileId ? fileUrl(menu.logoFileId, 320) : null)]).then(
      ([picture, logo]) => {
        const context = canvas.current?.getContext('2d')
        if (gone || !context) return
        drawMenuPicture(context, { menu, section, dishes, shape, photo: picture, logo })
        setReady(true)
      },
    )
    return () => {
      gone = true
    }
  }, [menu, section, dishes, shape])
  const save = () =>
    canvas.current?.toBlob((blob) => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = name
      link.click()
      URL.revokeObjectURL(link.href)
    }, 'image/png')
  return (
    <div className="grid gap-2">
      <canvas
        ref={canvas}
        width={width}
        height={height}
        role="img"
        aria-label={dishes.map((d) => d.name).join(', ')}
        data-ready={ready}
        className="w-full border border-line"
      />
      <Button onClick={save} disabled={!ready} icon={<Download className="size-4" aria-hidden />}>
        {t('picture_export.save')}
      </Button>
    </div>
  )
}
