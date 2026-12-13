import { useBalance } from '../hooks/useBalance.js'
import { useNow } from '../hooks/useNow.js'
import { useUsage } from '../hooks/useUsage.js'
import { formatSessionCost, getUsageRows } from '../utils/usageFormatter.js'

export default function UsagePanel() {
  const { usage, delivery } = useUsage()
  const { sessionCost, currency } = useBalance()
  const now = useNow(Boolean(usage.started_at) && !usage.ended_at)

  const isUnbilled = Boolean(usage.session_id) && !usage.call_id
  const missing = usage.missing_usage_reports

  return (
    <section className="card">
      <h2 className="font-medium">Session usage</h2>
      <dl className="mt-3 space-y-2 text-sm">
        {getUsageRows(usage, now).map((row) => (
          <div key={row.label} className="flex justify-between">
            <dt className="text-gray-600">{row.label}</dt>
            <dd className="tabular-nums">{row.value}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-gray-200 pt-2 font-medium">
          <dt>Session Cost</dt>
          <dd>{formatSessionCost(sessionCost, currency ?? undefined)}</dd>
        </div>
      </dl>
      <div className="mt-2 space-y-1 text-sm text-gray-600">
        <p>
          {isUnbilled
            ? 'Development mode: the billing backend was unavailable, so this interview is measured but not billed.'
            : 'Charged after each answer.'}
        </p>
        {missing > 0 && (
          <p>
            {missing} {missing === 1 ? 'request' : 'requests'} came back without usage data and{' '}
            {missing === 1 ? 'is' : 'are'} not included.
          </p>
        )}
        {delivery.error && (
          <p role="alert" className="text-amber-600">
            {delivery.error}
          </p>
        )}
      </div>
    </section>
  )
}
