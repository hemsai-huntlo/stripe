import { createContext, useEffect, useMemo, useSyncExternalStore } from 'react'
import { balanceStore, usageSession } from './stores.js'

export const BalanceContext = createContext(null)

// Also retries usage that could not be delivered, because it changes the balance.
function refreshBalance() {
  usageSession.queue.run()
  return balanceStore.refresh()
}

export function BalanceProvider({ children }) {
  const state = useSyncExternalStore(balanceStore.subscribe, balanceStore.getState)

  useEffect(() => {
    const handleVisibility = () => balanceStore.setPaused(document.hidden)
    const handleFocus = () => balanceStore.refresh()

    handleVisibility()
    balanceStore.start()
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleFocus)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleFocus)
      balanceStore.stop()
    }
  }, [])

  const value = useMemo(() => ({ ...state, refreshBalance }), [state])
  return <BalanceContext value={value}>{children}</BalanceContext>
}
