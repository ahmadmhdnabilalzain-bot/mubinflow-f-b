import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { ApprovalProvider } from './app/approval-provider.tsx'
import { router } from './app/routes.tsx'
import './app/styles.css'
import { ApiError } from './shared/api'
import { I18nProvider } from './shared/i18n'
import { ToastProvider } from './shared/ui'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // Mistakes are not retried. Lost connections are.
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 3,
    },
  },
})

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing')
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <ApprovalProvider>
            <RouterProvider router={router} />
          </ApprovalProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
)
