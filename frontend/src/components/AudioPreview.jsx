import { Trash2 } from 'lucide-react'
import { formatDuration } from '../utils/formatDuration.js'

export default function AudioPreview({ src, duration, onDelete }) {
  if (!src) return null

  return (
    <div className="flex flex-wrap items-center gap-3">
      <audio
        className="h-10 min-w-0 flex-1 basis-60"
        src={src}
        controls
        preload="metadata"
        aria-label="Recorded answer"
      />
      <span className="text-sm text-gray-600">{formatDuration(duration)}</span>
      {onDelete && (
        <button type="button" className="btn-secondary" onClick={onDelete}>
          <Trash2 size={16} aria-hidden="true" />
          Delete
        </button>
      )}
    </div>
  )
}
