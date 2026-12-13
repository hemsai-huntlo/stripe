// Runs the AI service as a Vercel function. vercel.json sends every /api/ai/* request here, and
// Express then routes it by its original path.
export { default } from '../server/app.js'
