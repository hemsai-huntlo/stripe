import { useContext } from 'react'
import { BalanceContext } from '../context/BalanceContext.jsx'

/**
 * The balance reported by the billing backend, shared by the whole app: balance, currency,
 * sessionCost, lowBalance, insufficientBalance, loading, error, lastUpdated, topUp and
 * refreshBalance(). See balanceStore.js for what the null values mean.
 */
export const useBalance = () => useContext(BalanceContext)
