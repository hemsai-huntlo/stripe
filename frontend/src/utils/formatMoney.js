export const formatAmount = (amount, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)

export const formatUsd = (amount) => formatAmount(amount)
