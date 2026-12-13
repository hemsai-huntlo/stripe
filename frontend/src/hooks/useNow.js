import { useEffect, useState } from 'react'

// The current time in ms, updated every second while `isActive`.
export function useNow(isActive = true) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    if (!isActive) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [isActive])

  return now
}
