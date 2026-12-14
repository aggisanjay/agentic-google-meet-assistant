# Agentic Calendar frontend

Next.js App Router with React, TypeScript and Tailwind. See the [project setup](../README.md) for the Express backend, Descope configuration and Google permissions.

- `/` includes an interactive sample calendar and a world clock with a WebGL globe on supported devices.
- `/sign-in` uses the Descope sign-up-or-in flow.
- `/dashboard` is an authenticated workspace for chat, group planning, email drafts, approvals and your upcoming events.

Set `NEXT_PUBLIC_DESCOPE_PROJECT_ID` and `NEXT_PUBLIC_API_URL` in `.env.local` before starting or building. Run `npm ci`, then `npm run dev`. Use `npm run build` and `npm start` for production.

## Manual checks

Verify the sample week and date controls, time-zone selector, keyboard focus and reduced motion. With a test account, connect Google, open a chat, dictate and edit a message, plan a meeting, inspect Review and discard it. Refresh the page and verify that the discarded item stays in history. Only use controlled recipients for live delivery tests.
