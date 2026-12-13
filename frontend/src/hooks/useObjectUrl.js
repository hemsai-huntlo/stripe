import { useEffect, useState } from 'react'

// Creates an object URL for a Blob and revokes it when the blob changes or the component unmounts.
export function useObjectUrl(blob) {
  const [url, setUrl] = useState(null)

  useEffect(() => {
    if (!blob) return undefined

    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)

    return () => {
      URL.revokeObjectURL(objectUrl)
      setUrl(null)
    }
  }, [blob])

  return blob ? url : null
}
