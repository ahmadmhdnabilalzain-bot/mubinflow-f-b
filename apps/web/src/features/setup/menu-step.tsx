import { type SetupStatus, setupApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, LinkButton, QueryView, Table, useErrorText, useToast } from '@/shared/ui'

/** A menu to start from: taken as a whole, then published or thrown away as a whole. */
export function MenuStep({ sample, refresh }: { sample: SetupStatus['sample']; refresh: () => void }) {
  const t = useT('setup')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const format = useFormat()
  const onError = (e: unknown) => toast('error', errorText(e))
  const dishes = useApi(setupApi.sampleDishes, { enabled: !sample?.published })
  const take = useAction(setupApi.takeSample, { onDone: refresh })
  const publish = useAction(setupApi.publishSample, { onDone: refresh })
  const drop = useAction(setupApi.undoImport, { onDone: refresh })

  const { branch } = useSession()
  const leftOut = [
    branch.venueTypes.some((v) => ['bar', 'lounge', 'nightclub'].includes(v)) &&
      !branch.alcoholLicensed &&
      'menu.no_alcohol',
    branch.venueTypes.some((v) => ['shisha', 'lounge'].includes(v)) &&
      !branch.shishaLicensed &&
      'menu.no_shisha',
  ].filter((key): key is string => Boolean(key))
  return (
    <div className="grid gap-4">
      {/* Above the dishes: until it is published nothing on it can be sold. */}
      {sample && !sample.published && (
        <div className="grid justify-items-start gap-2 rounded-card border border-line bg-warn-soft p-4">
          <p className="font-medium" role="status">
            {t('menu.taken', { count: sample.items })}
          </p>
          <p>{t('menu.confirm_allergens')}</p>
          <Button busy={publish.isPending} onClick={() => publish.mutate({}, { onError })}>
            {t('menu.publish')}
          </Button>
        </div>
      )}
      {!sample &&
        leftOut.map((key) => (
          <p key={key} className="text-warn">
            {t(key)}{' '}
            <Link to="/settings/company" className="font-semibold underline">
              {t('menu.licence_where')}
            </Link>
          </p>
        ))}
      {!sample?.published && (
        <QueryView query={dishes}>
          {(data) => (
            <>
              <h3 className="font-semibold">{t('menu.sample', { count: data.dishes.length })}</h3>
              <Table
                caption={t('menu.sample', { count: data.dishes.length })}
                rows={data.dishes}
                rowKey={(d) => d.name}
                columns={[
                  { key: 'name', header: t('menu.dish'), cell: (d) => (lang === 'ar' ? d.nameAr : d.name) },
                  {
                    key: 'allergens',
                    header: t('menu.allergens'),
                    cell: (d) =>
                      d.allergens.length
                        ? d.allergens.map((a) => t(`catalog:allergen.${a}`)).join(lang === 'ar' ? '، ' : ', ')
                        : t('menu.none'),
                  },
                  {
                    key: 'price',
                    header: t('menu.price'),
                    align: 'end',
                    cell: (d) => format.money(d.priceFils),
                  },
                ]}
              />
            </>
          )}
        </QueryView>
      )}
      {!sample && (
        <Button
          className="justify-self-start"
          busy={take.isPending}
          onClick={() => take.mutate({}, { onError })}
        >
          {t('menu.take')}
        </Button>
      )}
      <div className="flex flex-wrap gap-2">
        {sample && (
          <>
            <LinkButton to={`/menu/menus/${sample.menuId}`} variant="secondary">
              {t('menu.change')}
            </LinkButton>
            <Button
              variant="secondary"
              busy={drop.isPending}
              onClick={() => drop.mutate({ params: { id: sample.runId } }, { onError })}
            >
              {t('menu.throw_away')}
            </Button>
          </>
        )}
        <LinkButton to="/menu/library" variant="secondary">
          {t('menu.library')}
        </LinkButton>
        <LinkButton to="/setup/imports" variant="secondary">
          {t('menu.import')}
        </LinkButton>
        <LinkButton to="/menu/items" variant="quiet">
          {t('menu.type')}
        </LinkButton>
      </div>
    </div>
  )
}
