import { useEffect } from 'react'
import { useUsage } from './useUsage.js'

// Tells the usage session when to report: after each submitted answer, and when the interview ends.
export function useCallReporting({ interviewId, status, history, isLoadingSummary }) {
  const { reportTurn, endUsageSession, closeUsageSession } = useUsage()

  useEffect(() => {
    if (history.length > 0) reportTurn(interviewId)
  }, [interviewId, history.length, reportTurn])

  const isCompleted = status === 'completed'
  useEffect(() => {
    if (isCompleted) endUsageSession(interviewId)
  }, [isCompleted, interviewId, endUsageSession])

  // The summary also uses tokens, so the call is only ended once it has loaded or failed.
  const isOver = isCompleted && !isLoadingSummary
  useEffect(() => {
    if (isOver) closeUsageSession(interviewId)
  }, [isOver, interviewId, closeUsageSession])

  // Leaving the page ends the interview.
  useEffect(() => () => closeUsageSession(), [closeUsageSession])
}
