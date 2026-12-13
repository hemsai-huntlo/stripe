import BalanceCard from '../components/BalanceCard.jsx'
import InterviewPanel from '../components/InterviewPanel.jsx'
import UsagePanel from '../components/UsagePanel.jsx'
import { useCallReporting } from '../hooks/useCallReporting.js'
import { useInterview } from '../hooks/useInterview.js'

export default function Interview() {
  const interview = useInterview()
  useCallReporting(interview)

  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">AI Interview Coach</h1>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <InterviewPanel interview={interview} />
        </div>
        <aside className="space-y-4">
          <BalanceCard />
          <UsagePanel />
        </aside>
      </div>
    </>
  )
}
