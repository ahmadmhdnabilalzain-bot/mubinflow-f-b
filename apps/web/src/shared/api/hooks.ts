import type { Endpoint, ResponseOf } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import {
  keepPreviousData,
  type QueryKey,
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { useEffect, useRef } from 'react'
import { keepUnanswered, sendingDone, sendingKey, takeUnanswered } from '../lib/sending-key.ts'

import { useApprovalRequest } from './approval.ts'
import { ApiError, type CallOptions, call, currentBranchId, pathOf } from './client.ts'
import { subscribeLive } from './live.ts'
import { refreshLive } from './refresh.ts'

/** Cache key of an operation. Pass it alone to refresh every variant. */
export function keyOf<E extends Endpoint>(
  endpoint: E,
  options?: Pick<CallOptions<E>, 'params' | 'query'>,
): QueryKey {
  const base = [endpoint.method, endpoint.path, endpoint.scope === 'branch' ? currentBranchId() : null]
  return options ? [...base, options.params ?? null, options.query ?? null] : base
}

/** Reads data. Add live: ['ordering'] to refresh when the server announces that topic. */
export function useApi<E extends Endpoint>(
  endpoint: E,
  options: Pick<CallOptions<E>, 'params' | 'query'> & {
    enabled?: boolean
    live?: string[]
    keepPrevious?: boolean
    /** Asks again after this many milliseconds. Only where live updates cannot reach, such as before sign-in. */
    every?: number | undefined
  } = {},
): UseQueryResult<ResponseOf<E>, ApiError> {
  const { params, query, enabled = true, live, keepPrevious, every } = options
  useLive(live ?? [], [endpoint])
  const result: UseQueryResult<unknown, ApiError> = useQuery<unknown, ApiError>({
    queryKey: keyOf(endpoint, { params, query }),
    queryFn: ({ signal }) => call(endpoint, { params, query, signal }),
    enabled,
    ...(keepPrevious ? { placeholderData: keepPreviousData } : {}),
    ...(every ? { refetchInterval: every } : {}),
  })
  // call() returns ResponseOf<E>. TanStack cannot infer through a generic contract type.
  return result as UseQueryResult<ResponseOf<E>, ApiError>
}

/**
 * Changes data, then refreshes the listed reads. When the person lacks the permission and the operation allows
 * it, a manager can approve with a PIN and the change goes through.
 */
export function useAction<E extends Endpoint>(
  endpoint: E,
  options: {
    refreshes?: Endpoint[]
    onDone?: (result: ResponseOf<E>) => void
    /**
     * For actions that add something each time: the same content keeps its key until it is answered, so a second tap
     * after a lost answer adds nothing. `{ id }` names a field of the body that is made anew for each tap.
     */
    once?: true | { id: string }
    /**
     * With `once`, for what is counted by the tap, such as a drink poured: a tap while the last
     * one is still on its way is another one. Only after a lost answer does the next tap repeat it.
     */
    perTap?: boolean
  } = {},
): UseMutationResult<ResponseOf<E>, ApiError, CallOptions<E>> {
  const client = useQueryClient()
  const requestApproval = useApprovalRequest()
  // A manager's yes that was not used up, because the server first asked for something to be done. It rolled the
  // first try back, so the same yes still counts for the second: one question, asked before the money moves.
  const yes = useRef<string | undefined>(undefined)
  return useMutation<ResponseOf<E>, ApiError, CallOptions<E>>({
    mutationFn: async (given) => {
      const { input, sending } = options.once
        ? keyed(endpoint, given, options.once, options.perTap ?? false)
        : { input: given }
      const answered = <T>(result: T) => {
        if (sending && !options.perTap) sendingDone(sending)
        return result
      }
      const asked = yes.current ? { ...input, approvalToken: yes.current } : input
      yes.current = undefined
      try {
        return answered(await call(endpoint, asked))
      } catch (error) {
        // A refusal is an answer; no answer, or a broken one, may have been done all the same.
        const unanswered = !(error instanceof ApiError) || error.status === 0 || error.status >= 500
        if (options.perTap && sending && unanswered) {
          keepUnanswered(sending, input.requestKey as string)
        }
        const permission =
          error instanceof ApiError && error.code === 'forbidden' ? error.details.permission : null
        if (!endpoint.approval || typeof permission !== 'string') throw error
        const approvalToken = await requestApproval(permission, {
          method: endpoint.method as 'POST' | 'PUT' | 'PATCH' | 'DELETE',
          path: pathOf(endpoint, input.params),
          body: input.body,
        })
        if (!approvalToken) throw error
        try {
          return answered(await call(endpoint, { ...input, approvalToken }))
        } catch (again) {
          if (again instanceof ApiError && again.code === 'give_back_on_terminal') yes.current = approvalToken
          throw again
        }
      }
    },
    onSuccess: async (result) => {
      options.onDone?.(result)
      await Promise.all(
        (options.refreshes ?? []).map((e) => client.invalidateQueries({ queryKey: keyOf(e) })),
      )
    },
  })
}

function keyed<E extends Endpoint>(
  endpoint: E,
  given: CallOptions<E>,
  once: true | { id: string },
  perTap: boolean,
) {
  const field = once === true ? null : once.id
  const body = given.body as Record<string, unknown> | undefined
  const said = field ? { ...body, [field]: undefined } : body
  const sending = `${endpoint.method} ${pathOf(endpoint, given.params)} ${JSON.stringify(said ?? null)}`
  const requestKey = perTap ? (takeUnanswered(sending) ?? newId()) : sendingKey(sending, null)
  const input = field
    ? { ...given, requestKey, body: { ...body, [field]: requestKey } }
    : { ...given, requestKey }
  return { input: input as CallOptions<E>, sending }
}

/** Refreshes reads when the server announces a change to one of the topics. */
export function useLive(topics: string[], refreshes: Endpoint[]): void {
  const client = useQueryClient()
  const topicKey = topics.join(',')
  const paths = refreshes.map((e) => `${e.method} ${e.path}`).join(',')
  // biome-ignore lint/correctness/useExhaustiveDependencies: topicKey and paths stand for the arrays
  useEffect(() => {
    if (!topicKey) return
    return subscribeLive((message) => {
      // "ready" comes after every reconnect, when changes may have been missed.
      if (message.topic !== 'ready' && !topics.includes(message.topic)) return
      if (message.branchId && currentBranchId() && message.branchId !== currentBranchId()) return
      for (const e of refreshes) {
        // After a reconnect a read from before may never come back: start over.
        if (message.topic === 'ready') client.invalidateQueries({ queryKey: keyOf(e) })
        else refreshLive(client, keyOf(e))
      }
    })
  }, [topicKey, paths, client])
}
