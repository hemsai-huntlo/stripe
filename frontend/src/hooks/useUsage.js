import { useContext } from 'react'
import { UsageContext } from '../context/UsageContext.jsx'

/**
 * `usage` holds the live totals of the current or last interview, and `delivery` the state of
 * reports to the billing backend. The recording functions are stable between renders.
 */
export const useUsage = () => useContext(UsageContext)
