import { useEffect, useState } from 'react'
import { getProfitability } from '../services/billingService.js'
import { formatUsd } from '../utils/formatMoney.js'

const columns = ['Date', 'Call', 'Revenue', 'AI Cost', 'Margin']

export default function Dashboard() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let ignore = false
    getProfitability().then(
      (result) => {
        if (!ignore) setData(result)
      },
      (cause) => {
        if (!ignore) setError(cause.message)
      },
    )
    return () => {
      ignore = true
    }
  }, [attempt])

  const totals = data?.totals
  const stats = [
    { label: 'Total Interviews', value: totals?.calls },
    { label: 'Total Revenue', value: totals && formatUsd(totals.billedUsd) },
    { label: 'Total AI Cost', value: totals && formatUsd(totals.vendorCostUsd) },
    { label: 'Net Profit', value: totals && formatUsd(totals.marginUsd) },
    { label: 'Profit Margin', value: totals && `${totals.marginPct}%` },
  ]

  function handleRetry() {
    setError(null)
    setAttempt((count) => count + 1)
  }

  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Dashboard</h1>

      {error && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
          <button type="button" className="btn-secondary" onClick={handleRetry}>
            Try Again
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {stats.map((stat) => (
          <div key={stat.label} className="card">
            <p className="text-sm text-gray-600">{stat.label}</p>
            <p className="mt-1 text-xl font-semibold">{stat.value ?? '—'}</p>
          </div>
        ))}
      </div>

      <section className="card mt-4">
        <h2 className="font-medium">Interview history</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 text-gray-600">
              <tr>
                {columns.map((column) => (
                  <th key={column} scope="col" className="py-2 pr-4 font-medium">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {data?.calls.map((call) => (
                <tr key={call.callId}>
                  <td className="py-2 pr-4">{new Date(call.startedAt).toLocaleString()}</td>
                  <td className="py-2 pr-4">{call.callId}</td>
                  <td className="py-2 pr-4">{formatUsd(call.billedUsd)}</td>
                  <td className="py-2 pr-4">{formatUsd(call.vendorCostUsd)}</td>
                  <td className="py-2 pr-4">{call.marginPct}%</td>
                </tr>
              ))}
              {!data?.calls.length && (
                <tr>
                  <td colSpan={columns.length} className="py-8 text-center text-gray-600">
                    {data || error ? 'No interviews to show.' : 'Loading...'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
