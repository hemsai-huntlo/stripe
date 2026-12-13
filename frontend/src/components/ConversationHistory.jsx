import { useEffect, useRef } from 'react'
import { useObjectUrl } from '../hooks/useObjectUrl.js'
import AudioPreview from './AudioPreview.jsx'

function SubmittedRecording({ audio }) {
  const url = useObjectUrl(audio.blob)

  return (
    <div className="space-y-2">
      <p className="text-gray-600">Audio answer recorded</p>
      <AudioPreview src={url} duration={audio.duration} />
    </div>
  )
}

export default function ConversationHistory({ history }) {
  const scrollRef = useRef(null)

  // Keep the latest answer in view.
  useEffect(() => {
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [history.length])

  return (
    <section className="card">
      <h2 className="text-sm font-medium">Conversation</h2>
      <div ref={scrollRef} className="mt-2 max-h-96 min-h-48 overflow-y-auto text-sm">
        {history.length === 0 ? (
          <p className="text-gray-600">No messages yet.</p>
        ) : (
          <ol className="divide-y divide-gray-200">
            {history.map((entry, index) => (
              <li key={entry.question.id} className="space-y-2 py-3 first:pt-0">
                <p className="font-medium">
                  {index + 1}. {entry.question.text}
                </p>
                {entry.text && <p className="break-words whitespace-pre-wrap">{entry.text}</p>}
                {entry.audio && <SubmittedRecording audio={entry.audio} />}
                {entry.feedback && (
                  <p className="text-gray-600">
                    <span className="font-medium">Feedback:</span> {entry.feedback}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
