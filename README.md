# Agentic Calendar

An AI executive assistant for Google Calendar, Meet and optional Gmail follow-ups. Ask a question by voice or text, plan a group meeting, or prepare an email. The assistant can read availability and draft actions. Only an authenticated decision in **Review** can queue a change.

## Try a workflow

1. Sign in, connect Google and check **Agenda**.
2. Ask **Assistant** to “Find 30 minutes next week with mia@example.org and sam@example.org. Suggest three options and draft a launch agenda.” Use addresses you control when testing an actual booking.
3. Choose an option in chat. Alternatively, open **Plan** and select the day, guests, duration and agenda directly.
4. Open **Review**. Verify the guests, local time, agenda, Meet setting and any guests whose availability is unknown. Discard or approve the draft.
5. Track the actual result in Review. Invitations use Calendar updates. For a separate follow-up, use **Email** with an optional delivery time.

The new client pauses chat when Review is unavailable and uses a separate chat route to avoid contacting an older backend with direct write tools. The landing page uses a labeled example with no network writes. The dashboard uses authenticated APIs. Speech recognition depends on browser support and may send audio to the browser vendor. Dictation only fills the input.

## Set up

Use Node.js 22 or 24, npm and PostgreSQL. From the repository root, `docker compose up -d postgres` starts the local development database. Use separate credentials and a private database in deployed environments.

In `backend/.env` configure the following.

```dotenv
PORT=4000
APP_URL=http://localhost:3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5442/agentic_calendar_app_db
DESCOPE_PROJECT_ID=
DESCOPE_MANAGEMENT_KEY=
DESCOPE_CALENDAR_CONNECTION_ID=google-calendar
AI_MODEL=
GOOGLE_GEMINI_API_KEY=
```

- Set `AI_MODEL` to a supported Mastra provider/model ID and provide that provider's server-side key. The backend also recognizes `OPENAI_API_KEY` and `HF_TOKEN`. Use a tool-capable model.
- For a Gemini primary, Mastra retries transient failures up to twice in the same model step. It can then try `google/gemini-3.1-flash-lite` with the same Google key. Set `GEMINI_FALLBACK_MODEL` to another tool-capable Gemini model or `off`. Provider quotas and billing still apply.
- A configured Hugging Face token enables the final fallback. Set `HF_FALLBACK_ENABLED=false` to keep fallback requests off Hugging Face. An HTTP 402 from the Hugging Face router pauses that fallback for 15 minutes per backend process. Check the account's inference credits if you want to use it.
- After an idle tab resumes, the dashboard uses Descope to refresh an expired session. If refresh also expires, sign in again. The backend continues to require a verified session before any calendar operation. Run `node --test tests/session.test.mjs` in `frontend` with Node 24 to test session handling.
- Configure the Descope `sign-up-or-in` flow and a Google outbound application matching the connection ID. Allow your frontend origin and its `/dashboard` return URL. Register the redirect URI shown by Descope with your Google OAuth client.
- Enable Google Calendar API and request access for events and availability, for example `https://www.googleapis.com/auth/calendar.events` and `https://www.googleapis.com/auth/calendar.freebusy`. Guest visibility depends on calendar sharing. Test with accounts you control.
- For separate email delivery, enable Gmail API and add `https://www.googleapis.com/auth/gmail.send` to the same outbound application. Reconnect Google after changing scopes. The assistant only implements sending. It has no inbox-reading tool.
- For optional read-only MCP access, configure `SERVER_URL` and `DESCOPE_MCP_SERVER_WELL_KNOWN_URL`.

In `frontend/.env.local` configure the public project ID and API origin.

```dotenv
NEXT_PUBLIC_DESCOPE_PROJECT_ID=
NEXT_PUBLIC_API_URL=http://localhost:4000
```

Install and start the backend in one terminal.

```sh
cd backend
npm ci
npm run migrate
npm run dev
```

Start the frontend in a second terminal.

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Without the public Descope project ID the home page works and sign-in shows a configuration notice. Never put management or provider keys in public variables.

## Deployment

Run `npm ci` and `npm run build` in both directories. Set public Next.js variables **before building** and match the deployed frontend origin in `APP_URL`. From the backend directory run `npm run migrate` before serving traffic. Migration 003 creates the action queue and its constraints. Use `npm start` in each directory. The Express server runs the polling worker, so scheduled delivery requires a running backend. A sleeping instance can miss the delivery window.

## Review and execution

- The owner comes from the Descope session. The server validates the proposal and stores its payload in PostgreSQL. Approval accepts the action ID and a decision only. The model has no approval tool.
- A pending draft expires after 30 minutes. Approved work can be withdrawn until claimed. The worker uses row locking and a unique index to process at most one action per account at a time. A scheduled email may be requested up to 30 days ahead. Delivery over 15 minutes late fails for manual review.
- Calendar creation uses a stable event ID per action. Meeting updates and cancellations use the reviewed Google event version. A newly busy slot or loss of previously visible availability stops execution. External calendar changes can still race the final check.
- The planner checks up to 20 guest addresses in the organizer’s time zone. It returns up to 16 half-hour starts on weekdays between 09:00 and 17:00. Unreadable guest calendars are flagged, never assumed free. Review can still approve an invitation to these guests.
- Changes to all-day events, entire recurring series, events you do not organize and moves overlapping the original slot should be made directly in Google Calendar.
- A provider timeout or worker interruption can leave delivery uncertain. Check Google Calendar or Gmail Sent before retrying. Interrupted writes are never blindly replayed.
- Review shows the most recent 100 actions with open work first. Action payloads include recipients, agendas and message bodies. Deleting a chat does not remove its actions. Set an appropriate database retention and access policy before storing sensitive material.

## Tests and evaluation

Run from `backend`.

| Command | Coverage |
| --- | --- |
| `npm test` | Authentication, time zones, scheduling, tool execution and the review workflow |
| `npm run eval` | Offline regression checks using the production tools, Express routes, a temporary PGlite database and simulated Google services |
| `npm run eval:live` | Opt-in evaluation of a real model using 15 synthetic prompts and isolated tool adapters. Requires a provider key and may incur usage fees. |

The live runner compares observed tool calls, selected arguments and unexpected drafts against the dataset. It prints each outcome and elapsed time and exits nonzero on failure. It does not test Google delivery or grade the factual accuracy of every answer. Offline results do not establish model accuracy.

## API

Use a Descope bearer session on all `/api` routes. Unauthenticated health endpoints are `GET /health` and `GET /ready`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/connections` | Connection state |
| `POST /api/connections/connect`, `POST /api/connections/refresh-status` | Google authorization and status refresh |
| `POST /api/agent/reviewed-chat` (also `/api/agent/chat` for existing clients) | Stream messages, tool activity and source details |
| `GET /api/agent/threads`, `GET/DELETE /api/agent/threads/:threadId` | Conversation history |
| `GET /api/assistant/agenda` | Upcoming events |
| `POST /api/assistant/slots` | Time-window and guest availability |
| `GET/POST /api/assistant/actions` | List or propose an action |
| `POST /api/assistant/actions/:id/approve` | Queue the reviewed payload |
| `POST /api/assistant/actions/:id/reject` | Discard pending work or withdraw queued work |

The older audit and plan in `docs/` describe earlier revisions. See [the architecture notes](docs/architecture.md) for the current write path.
