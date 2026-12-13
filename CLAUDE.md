# Talkmeter — working rules for Claude Code

## Delegate coding to Cursor's agent
You are the orchestrator. Do NOT write application code yourself. For every code change:

1. Write a short prompt for Cursor's agent with: Read first (exact files), Goal, Task (numbered), Constraints, Verify (commands + "report the diff summary and build result"). Save it in `prompts/<task-name>.md`.
2. Run it headless from the repo root:
   `agent -p --force --output-format text "$(cat prompts/<task-name>.md)"`
   (check `agent --help` if a flag is rejected)
3. Review the result yourself: `git diff`, run the build/dev server, curl the endpoints. Fix by sending a follow-up prompt to `agent`, not by editing code yourself.
4. Report back to the user in 2-3 lines: what changed, what was verified, what's left.

Every prompt's Verify section must only use commands that exit: dev servers run in the background with `&`, curls use `--max-time`, and the server is killed at the end. `agent -p` hangs forever on a foreground `npm run dev` or `curl -N`.

Small edits (a config value, one line, docs, prompts) you may do directly.

## Project
- `API.md` is the contract between frontend and backend. Read it before any task.
- `backend/` — Node/Express, Stripe + Metronome billing (owner: Dhruval)
- `frontend/` — Next.js on Vercel, voice UI (owner: Hemsai). Don't touch unless asked.

## Rules
- Never print, log or commit secrets. `.env` / `.env.local` stay gitignored. Check `git status` before any commit.
- Stripe sandbox only (`sk_test_`). The same key authenticates Metronome.
- Don't commit or push unless the user says so.
