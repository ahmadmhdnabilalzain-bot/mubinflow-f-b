import { useSession } from '@/entities/session'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, useErrorText, useToast } from '@/shared/ui'

export function useBranchName() {
  const { me } = useSession()
  const name = useLocalName()
  return (id: string) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? name(branch) : ''
  }
}

export function useFailed() {
  const toast = useToast()
  const errorText = useErrorText('segments')
  return { onError: (e: unknown) => toast('error', errorText(e)) }
}

/** Which branches, with the saved groups as a short way to tick them. */
export function BranchPicker({
  value,
  onChange,
  groups = [],
}: {
  value: string[]
  onChange: (ids: string[]) => void
  groups?: { id: string; name: string; branchIds: string[] }[]
}) {
  const t = useT('segments')
  const { me } = useSession()
  const name = useLocalName()
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">{t('head.branches', { count: value.length })}</legend>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => onChange(me.branches.map((b) => b.id))}>
          {t('head.all')}
        </Button>
        {groups.map((g) => (
          <Button key={g.id} size="sm" variant="secondary" onClick={() => onChange(g.branchIds)}>
            <bdi>{g.name}</bdi>
          </Button>
        ))}
      </div>
      <div className="grid max-h-56 gap-x-4 overflow-y-auto sm:grid-cols-2">
        {me.branches.map((b) => (
          <CheckboxField
            key={b.id}
            label={name(b)}
            checked={value.includes(b.id)}
            onChange={(on) => onChange(on ? [...value, b.id] : value.filter((x) => x !== b.id))}
          />
        ))}
      </div>
    </fieldset>
  )
}
