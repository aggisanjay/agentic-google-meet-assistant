# Calendar assistant architecture

The Next.js client owns the interactive views. Express validates Descope bearer sessions, derives the owner and resolves Google access through the outbound connection. The chat path uses Mastra memory and streams progress over SSE. The form and agent paths share the same draft preparation service.

```mermaid
flowchart TD
  A["Signed-in workspace"] --> B["Express session check"]
  B --> C["Chat with Mastra"]
  B --> D["Planner or email form"]
  C --> E["Validate and prepare draft"]
  D --> E
  E --> F["PostgreSQL pending actions"]
  F --> G{"Owner decision"}
  G -->|Discard| H["Rejected"]
  G -->|Approve| I["Queue for delivery"]
  I --> J["Worker claims due task"]
  J --> K["Check timing and current availability"]
  K --> L["Calendar or Gmail"]
  L --> M["Record receipt or failure"]
  K -->|Conflict| M
  M --> N["Review history"]
```

The agent can use read tools and propose actions. The write worker receives approved rows only. Neither the LLM nor the read-only MCP tool has a route to approve an action. The dashboard polls for state changes while visible and refreshes its agenda after completion.

Time zone calculations use IANA names. Guests whose calendars are private or missing remain visibly unverified. The worker rechecks the stored selection and stops if a previously verified calendar becomes unavailable.

See [setup and limits](../README.md) and [the database migration](../backend/sql/003_assistant_actions.sql).
