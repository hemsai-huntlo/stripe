// Runs the AI service on this computer, with the keys from frontend/.env.
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import app from './app.js'

const PORT = 3001

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true })

app.listen(PORT, '127.0.0.1', (error) => {
  if (error) {
    console.error(`AI service could not start on port ${PORT}: ${error.code}`)
    process.exit(1)
  }
  console.log(`AI service listening on http://localhost:${PORT}`)
})
