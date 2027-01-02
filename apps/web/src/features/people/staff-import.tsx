import { peopleApi, type StaffImportRow } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { ImportDialog, useErrorText, useToast } from '@/shared/ui'

const FIELDS = [
  { key: 'name', required: true, guesses: ['name', 'full name', 'employee', 'الاسم', 'اسم الموظف'] },
  { key: 'nameAr', guesses: ['arabic name', 'name arabic', 'الاسم بالعربية'] },
  { key: 'job', required: true, guesses: ['job', 'position', 'role', 'title', 'الوظيفة', 'المهنة'] },
  { key: 'phone', guesses: ['phone', 'mobile', 'الهاتف', 'الجوال'] },
  { key: 'startDate', guesses: ['start date', 'joining date', 'joined', 'تاريخ المباشرة', 'تاريخ التعيين'] },
  { key: 'basic', pay: true, guesses: ['basic', 'basic salary', 'الراتب الأساسي'] },
  { key: 'housing', pay: true, guesses: ['housing', 'housing allowance', 'بدل السكن'] },
  { key: 'transport', pay: true, guesses: ['transport', 'transport allowance', 'بدل النقل'] },
] as const

/** Brings a team in from a spreadsheet, into the branch the person is working in. */
export function StaffImport({ onClose }: { onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const errorText = useErrorText('people')
  const toast = useToast()
  const { branch, can } = useSession()
  const send = useAction(peopleApi.importStaff, { refreshes: [peopleApi.listStaff, peopleApi.overview] })
  return (
    <ImportDialog
      title={t('import.title')}
      hint={t('import.hint', { branch: localName(branch) })}
      fields={FIELDS.filter((f) => !('pay' in f) || can('people.manage_pay')).map((f) => ({
        key: f.key,
        label: t(`import.field.${f.key}`),
        guesses: [...f.guesses],
        ...('required' in f ? { required: true } : {}),
      }))}
      onClose={onClose}
      onImport={async (rows) => {
        const result = await send
          .mutateAsync({ body: { rows: rows as unknown as StaffImportRow[] } })
          .catch((error: unknown) => {
            throw new Error(errorText(error))
          })
        if (result.problems.length > 0) {
          throw new Error(
            [
              t('import.nothingAdded'),
              ...result.problems
                .slice(0, 8)
                .map((p) => t('import.row', { row: p.row + 1, problem: t(`import.problem.${p.code}`) })),
            ].join('\n'),
          )
        }
        toast('done', t('import.done', { count: result.added }))
      }}
    />
  )
}
