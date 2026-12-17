# Alcovia SDE Intern Take-Home

Take-home assignment for the SDE Intern (AI Agents & Internal Systems) role at Alcovia.


Do not open pull requests against this repo. Build in your own repository and send us the link.

# Alcovia Assistant Tools

HTTP tool service in `backend/` and responsive assistant client in `frontend/` for the Alcovia take-home. The service reads the supplied JSON files directly and never writes to `data/`.

## Run

From the repository root, install dependencies once, then start the client and API together:

```powershell
npm ci
npm run dev
```

The UI is at `http://localhost:5174`; the API listens on port `8000`. Vite proxies `/tools`, `/session`, and `/reset` to the API. Run `npm test` for service tests. For a built single-origin deployment, run `npm run build` followed by `npm start` from the repository root.

## Tools

`POST /tools/<tool_name>` implements the eight assignment tools. `GET /tools` publishes descriptions and argument schemas; `POST /reset` restores the in-memory session state and clears `actions_log.jsonl`. Successful actions are appended to that log. Session changes replay from the log after a restart. No action sends a message or notification.

## Data decisions

All date comparisons use `data/meta.json`. Parent and coach scope must agree in both relationship files; teens can access only their own record. Session responses expose `summary_for_family` as `summary` and never return `internal_note`. FAQ results hide `internal` entries from teens and parents. Progress IDs are matched case-insensitively; ISO and `DD/MM/YYYY` source dates are normalized to ISO on output. The newer reschedule FAQ (12 hours' notice, three per month) takes precedence; winter-break dates are refused.

For local development, the account selector supplies the assignment's caller fields. In production (`NODE_ENV=production`), identity must come from a trusted gateway via `x-authenticated-caller-id` and `x-authenticated-role`; the gateway must strip incoming copies of those headers before setting its own. Production reset also requires `x-admin-reset-token` matching `ALCOVIA_RESET_TOKEN`. Connect a real login provider/gateway before public deployment. The small JSON dataset and action log are single-process storage; multi-instance deployments should move mutable state to a transactional database.
