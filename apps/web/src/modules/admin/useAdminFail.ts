import { useCallback } from 'react'
import { toast } from '@/shared/components/toastStore'
import { AdminError } from './AdminService'

/** A wrong or expired secret signs out; anything else becomes a toast. */
export function useAdminFail(onSignOut: () => void) {
  return useCallback((err: unknown) => {
    if (err instanceof AdminError && err.status === 401) return onSignOut()
    toast.error(err instanceof AdminError ? err.message : 'Something went wrong.')
  }, [onSignOut])
}
