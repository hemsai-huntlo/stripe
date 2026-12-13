import { useState } from 'react'
import { createTopUpLink } from '../services/billingService.js'

const TOP_UP_CREDITS = 1000

export default function TopUpButton() {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)

  async function handleClick() {
    // Opened right away, because browsers block new tabs that open after a request.
    // A new tab keeps the interview running here.
    const tab = window.open('', '_blank')
    setIsLoading(true)
    setError(null)
    try {
      const { url } = await createTopUpLink(TOP_UP_CREDITS)
      if (tab) {
        tab.opener = null
        tab.location.href = url
      } else {
        setError('Allow pop-ups for this site to top up.')
      }
    } catch (cause) {
      tab?.close()
      setError(cause.message)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      {error && (
        <span role="alert" className="text-sm text-red-600">
          {error}
        </span>
      )}
      <button type="button" className="btn-primary" onClick={handleClick} disabled={isLoading}>
        Top Up
      </button>
    </>
  )
}
