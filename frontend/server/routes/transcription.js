import { Router } from 'express'
import multer from 'multer'
import { ServiceError } from '../errors.js'
import { transcribe } from '../services/deepgramService.js'

const MAX_AUDIO_MB = 25

// Recordings stay in memory and are never written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, done) => {
    if (file.mimetype.startsWith('audio/')) done(null, true)
    else done(new ServiceError(415, 'unsupported_audio', 'Only audio recordings can be transcribed.'))
  },
}).single('audio')

function receiveAudio(req, res, next) {
  upload(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') {
      next(new ServiceError(413, 'audio_too_large', `The recording is larger than ${MAX_AUDIO_MB} MB.`))
    } else if (error && !(error instanceof ServiceError)) {
      next(new ServiceError(400, 'invalid_upload', 'The recording could not be uploaded.'))
    } else {
      next(error)
    }
  })
}

const router = Router()

router.post('/transcribe', receiveAudio, async (req, res) => {
  if (!req.file?.size) {
    throw new ServiceError(400, 'empty_audio', 'The recording is empty. Please record again.')
  }
  res.json(await transcribe({ buffer: req.file.buffer, mimeType: req.file.mimetype }))
})

export default router
