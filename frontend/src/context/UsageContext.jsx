import { createContext, useEffect, useMemo, useSyncExternalStore } from 'react'
import { usageSession } from './stores.js'

export const UsageContext = createContext(null)

// Usage lives above the pages, so it is kept when the user navigates.
export function UsageProvider({ children }) {
  const usage = useSyncExternalStore(usageSession.subscribe, usageSession.getSessionUsage)
  const delivery = useSyncExternalStore(
    usageSession.queue.subscribe,
    usageSession.queue.getState,
  )

  useEffect(() => {
    usageSession.queue.run() // anything left over from before a reload

    // `persisted` means the page may be restored with the interview still running.
    const handlePageHide = (event) => {
      if (event.persisted) usageSession.reportTurn()
      else usageSession.closeUsageSession()
    }
    window.addEventListener('pagehide', handlePageHide)
    return () => window.removeEventListener('pagehide', handlePageHide)
  }, [])

  const value = useMemo(() => ({ ...usageSession, usage, delivery }), [usage, delivery])
  return <UsageContext value={value}>{children}</UsageContext>
}
