# frontend

React app built with Vite, Tailwind CSS and React Router, plus a small local Express service that
calls Groq and Deepgram so their API keys never reach the browser.

```
npm install
npm run dev          # React app and AI service together
npm run dev:client   # React app only
npm run dev:server   # AI service only (port 3001)
npm run build
npm test             # unit tests, no network
```

Copy `.env.example` to `.env` and add the API keys. Restart the AI service after changing `.env`.
`http://localhost:3001/api/ai/health` shows whether the keys are configured.

- `api/ai.js`, `vercel.json` - run the AI service as a Vercel function
- `server/` - AI service (`/api/ai/*`): speech-to-text, interview questions, feedback, summary
- `src/pages/` - one file per route (`/` and `/dashboard`)
- `src/components/` - reusable UI pieces
- `src/hooks/` - interview session, microphone, transcription and text-to-speech
- `src/services/` - requests to the AI service and the billing backend, and usage measurement
- `src/context/` - live usage and balance, shared by all pages
- `src/data/interviewQuestions.js` - roles, difficulty levels and limits, shared with `server/`

Each interview is one call in the billing backend at `VITE_BACKEND_URL`: raw usage is sent once per
answer, and the backend decides what it costs. `API_CONTRACT.md` has the details. If the backend is
down, development builds still run interviews, measured but not billed. In development, requests go
through the Vite proxy (`/api/billing`). On Vercel, `vercel.json` does the same.

## Deploying to Vercel

Only this folder is deployed to Vercel. The billing backend runs elsewhere.

1. Project settings: Root Directory `frontend`, Framework Preset `Vite`.
2. Environment variables: `VITE_CUSTOMER_ID`, `GROQ_API_KEY` and `DEEPGRAM_API_KEY`. The first
   is built into the page, so redeploy after changing it.
3. `vercel.json` forwards `/api/billing` to the billing backend. If its address changes, update it there.
4. Set `FRONTEND_URL` on the billing backend to the address of the site, so that Stripe Checkout
   returns to it.

`https://<site>/api/ai/health` shows whether the AI keys are configured. The site has no sign-in, so
anyone with the address can use the AI keys and the demo customer's balance.
