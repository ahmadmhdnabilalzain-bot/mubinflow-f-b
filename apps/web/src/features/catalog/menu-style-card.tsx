import { catalogApi, MENU_LANGUAGES, type MenuStyle } from '@mubinflow/contracts'
import {
  DEFAULT_LETTERS,
  LAW_SIGNS,
  MENU_SIGNS,
  type MenuSign,
  menuPrice,
  PRICE_STYLES,
} from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { fileUrl, uploadFile } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import {
  Button,
  Card,
  CheckboxField,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** How this branch writes its menu, on guests' phones and on paper alike. */
export function MenuStyleCard() {
  const style = useApi(catalogApi.menuStyle, { live: ['catalog'] })
  return <QueryView query={style}>{(data) => <Form key={JSON.stringify(data)} saved={data} />}</QueryView>
}

function Form({ saved }: { saved: MenuStyle }) {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const save = useAction(catalogApi.saveMenuStyle, { refreshes: [catalogApi.menuStyle] })
  const [style, setStyle] = useState(saved)
  const letter = (sign: MenuSign) => style.signs.find((s) => s.sign === sign)?.letter
  const put = (sign: MenuSign, next: string | null) =>
    setStyle({
      ...style,
      signs: MENU_SIGNS.flatMap((s) => {
        const value = s === sign ? next : (letter(s) ?? null)
        return value === null ? [] : [{ sign: s, letter: value }]
      }),
    })
  return (
    <Card title={t('style.title')}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-soft">{t('style.intro')}</p>
        <SelectField
          label={t('style.price')}
          value={style.price}
          onChange={(e) => setStyle({ ...style, price: e.target.value as MenuStyle['price'] })}
          options={PRICE_STYLES.map((p) => ({ value: p, label: menuPrice(4_800, p) }))}
        />
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-medium">{t('style.signs')}</legend>
          <ul className="grid gap-2 sm:grid-cols-2">
            {MENU_SIGNS.map((sign) => {
              const law = LAW_SIGNS.includes(sign)
              const own = letter(sign)
              return (
                <li key={sign} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <CheckboxField
                      label={
                        law ? t('style.by_law', { sign: t(`style.sign.${sign}`) }) : t(`style.sign.${sign}`)
                      }
                      checked={law || own !== undefined}
                      disabled={law}
                      onChange={(on) => put(sign, on ? DEFAULT_LETTERS[sign] : null)}
                    />
                  </div>
                  <div className="w-20">
                    <TextField
                      label={t('style.letter', { sign: t(`style.sign.${sign}`) })}
                      hideLabel
                      dir="ltr"
                      maxLength={3}
                      disabled={!law && own === undefined}
                      value={own ?? DEFAULT_LETTERS[sign]}
                      onChange={(e) => put(sign, e.target.value || DEFAULT_LETTERS[sign])}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </fieldset>
        <TextField
          label={t('style.note_en')}
          dir="ltr"
          maxLength={300}
          value={style.noteEn}
          onChange={(e) => setStyle({ ...style, noteEn: e.target.value })}
        />
        <TextField
          label={t('style.note_ar')}
          dir="rtl"
          lang="ar"
          maxLength={300}
          value={style.noteAr}
          onChange={(e) => setStyle({ ...style, noteAr: e.target.value })}
        />
        <div className="grid gap-2">
          <label className="grid gap-1 font-medium">
            {t('style.healthy_logo')}
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                try {
                  // Public: guests see it on their phones beside the dish.
                  const { id } = await uploadFile(file, { isPublic: true })
                  setStyle((now) => ({ ...now, healthyLogoFileId: id }))
                } catch (error) {
                  toast('error', errorText(error))
                }
              }}
            />
          </label>
          {style.healthyLogoFileId && (
            <div className="flex items-center gap-3">
              <img src={fileUrl(style.healthyLogoFileId, 96)} alt="" className="size-12 object-contain" />
              <Button variant="quiet" onClick={() => setStyle({ ...style, healthyLogoFileId: null })}>
                {t('style.remove_logo')}
              </Button>
            </div>
          )}
          <CheckboxField
            label={t('style.hold_healthy')}
            checked={style.holdHealthyRule ?? false}
            onChange={(holdHealthyRule) => setStyle({ ...style, holdHealthyRule })}
          />
        </div>
        <TextField
          label={t('style.highlight_en')}
          hint={t('style.highlight_hint')}
          dir="ltr"
          maxLength={200}
          value={style.highlightEn ?? ''}
          onChange={(e) => setStyle({ ...style, highlightEn: e.target.value })}
        />
        <TextField
          label={t('style.highlight_ar')}
          dir="rtl"
          lang="ar"
          maxLength={200}
          value={style.highlightAr ?? ''}
          onChange={(e) => setStyle({ ...style, highlightAr: e.target.value })}
        />
        <SelectField
          label={t('style.third')}
          hint={t('style.third_hint')}
          placeholder={t('facts.none')}
          options={Object.entries(MENU_LANGUAGES).map(([value, label]) => ({ value, label }))}
          value={style.thirdLanguage ?? ''}
          onChange={(e) =>
            setStyle({ ...style, thirdLanguage: (e.target.value || null) as MenuStyle['thirdLanguage'] })
          }
        />
        <CheckboxField
          label={t('style.both')}
          checked={style.bothLanguages ?? false}
          onChange={(bothLanguages) => setStyle({ ...style, bothLanguages })}
        />
        <div>
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate(
                { body: style },
                {
                  onSuccess: () => toast('done', t('style.saved')),
                  onError: (e) => toast('error', errorText(e)),
                },
              )
            }
          >
            {t('style.save')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
