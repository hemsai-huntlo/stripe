import * as billingService from '../services/billingService.js'
import { createBalanceStore } from '../services/balanceStore.js'
import { createUsageQueue } from '../services/usageQueue.js'
import { createUsageTracker } from '../services/usageService.js'
import { createUsageSession } from '../services/usageSession.js'

// Created once, outside React, so that re-renders, StrictMode and page changes cannot reset usage
// or start a second polling loop.
export const balanceStore = createBalanceStore({
  fetchBalance: billingService.getBalance,
  openStream: billingService.openBalanceStream,
})

export const usageSession = createUsageSession({
  api: billingService,
  tracker: createUsageTracker(),
  balance: balanceStore,
  createQueue: (handlers) => createUsageQueue({ ...handlers, storage: window.sessionStorage }),
  // Development-only bypass: production builds never run an interview without a billing call.
  allowUnbilled: import.meta.env.DEV,
})
