# Alcovia Assistant Frontend

## Run

```powershell
npm ci
npm run dev
```

Run commands from the repository root. The API implementation and tests are in `backend/`. `npm run dev` starts the API on port `8000` and Vite on port `5174`; the Vite server proxies tool requests to the API. The development account selector is only a local identity switch for testing the role scopes.

The UI reads real records through `/tools/<tool>` and `/session`. Build and serve the frontend with `npm run build` then `npm start`. In production, the frontend hides account switching; deploy behind an identity gateway that injects the trusted identity headers described in the root README.

Run `npm test` for API integration and authorization tests. The supplied company data files remain read-only.