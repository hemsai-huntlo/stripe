import { formatAmount } from './formatMoney.js'

// How to show the state from useBalance(). Shared, so every place shows the same thing.
export function getBalanceView({
  balance,
  currency,
  lowBalance,
  insufficientBalance,
  loading,
  error,
}) {
  if (balance === null) {
    return {
      text: loading ? 'Loading...' : 'Balance unavailable',
      color: 'text-gray-600',
      warning: null,
      isStale: false,
    }
  }

  const view = { text: formatAmount(balance, currency), isStale: Boolean(error) }
  if (insufficientBalance) {
    return { ...view, color: 'text-red-600', warning: 'Insufficient balance' }
  }
  if (lowBalance) return { ...view, color: 'text-amber-600', warning: 'Low balance' }
  return { ...view, color: 'text-green-700', warning: null }
}

// "just now", "2 seconds ago", "3 minutes ago"
export function formatAge(timestamp, now) {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000))
  if (seconds < 1) return 'just now'
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'} ago`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
}
