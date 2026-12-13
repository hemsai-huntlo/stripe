import { Mic, Square } from 'lucide-react'
import { formatDuration } from '../utils/formatDuration.js'

const START_LABELS = {
  idle: 'Record',
  requesting_permission: 'Waiting for permission…',
  recorded: 'Re-record',
  error: 'Try Again',
}

export default function MicrophoneButton({ recordingState, duration, onStart, onStop, disabled }) {
  if (recordingState === 'recording') {
    return (
      <div className="flex items-center gap-3">
        <button type="button" className="btn-secondary" onClick={onStop}>
          <Square size={16} aria-hidden="true" />
          Stop
        </button>
        <span className="flex items-center gap-2 text-sm text-red-600">
          <span className="size-2 animate-pulse rounded-full bg-red-600" aria-hidden="true" />
          Recording {formatDuration(duration)}
        </span>
      </div>
    )
  }

  return (
    <button
      type="button"
      className="btn-secondary"
      onClick={onStart}
      disabled={disabled || recordingState === 'requesting_permission'}
    >
      <Mic size={16} aria-hidden="true" />
      {START_LABELS[recordingState]}
    </button>
  )
}
