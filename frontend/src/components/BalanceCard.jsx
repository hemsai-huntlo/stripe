import { useBalance } from '../hooks/useBalance.js'
import { useNow } from '../hooks/useNow.js'
import { formatAge, getBalanceView } from '../utils/balanceView.js'
import { formatSessionCost } from '../utils/usageFormatter.js'

export default function BalanceCard() {
  const state = useBalance()
  const { balance, currency, sessionCost, topUp, error, lastUpdated, refreshBalance } = state
  const view = getBalanceView(state)
  const now = useNow(lastUpdated !== null)

  return (
    <section className="card">
      <h2 className="text-sm text-gray-600">Available credits</h2>
      <p className={`mt-1 font-semibold ${balance === null ? 'text-lg' : 'text-2xl'} ${view.color}`}>
        {view.text}
      </p>
      {view.warning && (
        <p className={`mt-1 text-sm ${view.color}`}>
          {view.warning}
          {topUp?.status === 'started' && '. An automatic top-up has started.'}
          {topUp?.topUpLink && (
            <>
              {'. '}
              <a className="underline" href={topUp.topUpLink} target="_blank" rel="noreferrer">
                Top up now
              </a>
            </>
          )}
        </p>
      )}

      {balance !== null && (
        <div className="mt-3 text-sm text-gray-600">
          <p>Session cost: {formatSessionCost(sessionCost, currency)}</p>
          <p>Last updated: {formatAge(lastUpdated, now)}</p>
        </div>
      )}
      {error && (
        <div className="mt-3 space-y-2">
          <p role="alert" className="text-sm text-red-600">
            {view.isStale && 'This balance may be out of date. '}
            {error}
          </p>
          <button type="button" className="btn-secondary" onClick={refreshBalance}>
            Refresh
          </button>
        </div>
      )}
    </section>
  )
}
