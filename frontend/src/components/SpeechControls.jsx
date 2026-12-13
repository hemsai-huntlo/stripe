import { RotateCcw, Square, Volume2, VolumeX } from 'lucide-react'

export default function SpeechControls({ speech, onReplay, canReplay }) {
  if (!speech.isSupported) {
    return (
      <p className="text-sm text-gray-600">
        This browser cannot read questions aloud. You can still read them here.
      </p>
    )
  }

  const MuteIcon = speech.isMuted ? VolumeX : Volume2

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn-secondary"
        onClick={onReplay}
        disabled={!canReplay || speech.isMuted}
      >
        <RotateCcw size={16} aria-hidden="true" />
        {speech.isBlocked ? 'Play Question' : 'Replay Question'}
      </button>
      <button
        type="button"
        className="btn-secondary"
        onClick={speech.stopSpeaking}
        disabled={!speech.isSpeaking}
      >
        <Square size={16} aria-hidden="true" />
        Stop Speaking
      </button>
      <button type="button" className="btn-secondary" onClick={speech.toggleMute}>
        <MuteIcon size={16} aria-hidden="true" />
        {speech.isMuted ? 'Unmute' : 'Mute'}
      </button>
      {speech.isBlocked && canReplay && (
        <p className="text-sm text-gray-600">
          The question did not play automatically. Press Play Question to hear it.
        </p>
      )}
    </div>
  )
}
