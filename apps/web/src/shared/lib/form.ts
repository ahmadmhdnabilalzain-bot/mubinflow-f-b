import { toNestErrors } from '@hookform/resolvers'
import {
  type DefaultValues,
  type FieldError,
  type FieldValues,
  type UseFormReturn,
  useForm,
} from 'react-hook-form'
import type { z } from 'zod'
import { useI18n } from '../i18n/index.tsx'

type Issue = z.core.$ZodIssue
type Translate = (key: string, params?: Record<string, string | number>) => string

/** Says what is wrong in the person's language. A sentence written in the contract wins over the general ones. */
function sentence(issue: Issue, t: Translate, own: (message: string) => string | undefined): string {
  const written = own(issue.message)
  if (written) return written
  if (issue.code === 'too_small') {
    if (issue.origin === 'array') return t('validation.choose_one')
    if (issue.origin === 'string' && Number(issue.minimum) > 1) {
      return t('validation.min_length', { count: Number(issue.minimum) })
    }
    return issue.origin === 'string'
      ? t('validation.required')
      : t('validation.min', { min: Number(issue.minimum) })
  }
  if (issue.code === 'too_big') {
    return issue.origin === 'string'
      ? t('validation.max_length', { count: Number(issue.maximum) })
      : t('validation.max', { max: Number(issue.maximum) })
  }
  if (issue.code === 'invalid_format')
    return t(issue.format === 'email' ? 'validation.email' : 'validation.format')
  return t('validation.required')
}

/**
 * A form checked with the same schema the server uses.
 * Sentences written in the contract are translated under "validation.<sentence>" in the module's own texts.
 */
export function useZodForm<Output extends FieldValues, Input extends FieldValues>(
  schema: z.ZodType<Output, Input>,
  namespace: string,
  defaultValues: DefaultValues<Input>,
): UseFormReturn<Input, unknown, Output> {
  const { lang, translate, lookup } = useI18n()
  return useForm<Input, unknown, Output>({
    defaultValues,
    resolver: (values, _context, options) => {
      const result = schema.safeParse(values)
      if (result.success) return { values: result.data, errors: {} }
      const errors: Record<string, FieldError> = {}
      for (const issue of result.error.issues) {
        const path = issue.path.join('.')
        errors[path] ??= {
          type: issue.code ?? 'custom',
          message: sentence(
            issue,
            (key, params) => translate('common', key, params),
            (message) =>
              lookup(namespace, `validation.${message}`) ??
              lookup('common', `validation.${message}`) ??
              (lang === 'en' && isWritten(message) ? message : undefined),
          ),
        }
      }
      return { values: {}, errors: toNestErrors(errors, options) }
    },
  })
}

/** Zod's own messages start with these words. Anything else was written by us. */
const isWritten = (message: string) => !/^(Invalid|Too (small|big)|Unrecognized)/.test(message)
