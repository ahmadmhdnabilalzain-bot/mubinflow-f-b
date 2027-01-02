import type { Endpoint, ResponseOf } from '@mubinflow/contracts'
import {
  keepPreviousData,
  type QueryKey,
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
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
  options: { refreshes?: Endpoint[]; onDone?: (result: ResponseOf<E>) => void } = {},
): UseMutationResult<ResponseOf<E>, ApiError, CallOptions<E>> {
  const client = useQueryClient()
  const requestApproval = useApprovalRequest()
  return useMutation<ResponseOf<E>, ApiError, CallOptions<E>>({
    mutationFn: async (input) => {
      try {
        return await call(endpoint, input)
      } catch (error) {
        const permission =
          error instanceof ApiError && error.code === 'forbidden' ? error.details.permission : null
        if (!endpoint.approval || typeof permission !== 'string') throw error
        const approvalToken = await requestApproval(permission, {
          method: endpoint.method as 'POST' | 'PUT' | 'PATCH' | 'DELETE',
          path: pathOf(endpoint, input.params),
          body: input.body,
        })
        if (!approvalToken) throw error
        return call(endpoint, { ...input, approvalToken })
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
