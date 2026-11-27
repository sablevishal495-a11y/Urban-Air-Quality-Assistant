# Smog Season Assistant

A Google Gemini-powered assistant that helps families and communities get through severe winter smog and urban air pollution. It suggests low-emission daily routines, indoor air quality fixes and sustainable alternatives tailored to the household's location and lifestyle, and explains the direct impact of each choice in numbers people can act on.

## The problem

Every winter, temperature inversions trap traffic exhaust, crop and waste smoke, and heating emissions close to the ground in cities like Delhi, Lahore, Beijing and Kraków. Air-quality apps show a number such as "AQI 380", but families still have to work out:

- When is it least bad to go out, and what should we move indoors?
- Is our purifier actually enough for the bedroom?
- Which of our own habits add to the smog, and what would switching change?
- What can our building, school or neighbourhood do together?

## What it does

| Feature                        | How it helps                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Household profile**          | City, today's reading (India AQI, US AQI or raw PM2.5), vulnerable members (children, over-65s, asthma/COPD, heart conditions, pregnancy), commute, heating, cooking fuel, outdoor habits and free-text notes.                                                                                                  |
| **AI smog plan (Gemini)**      | A timed **daily routine** with each step rated low/medium/high exposure, **indoor air fixes** (cheapest first), **low-emission swaps** with an effort level and a quantified emission cut, **community actions**, and **warning signs** that need medical help, tailored to the vulnerable people in the house. |
| **Impact on every suggestion** | Each item says what it changes: µg/m³ of PM2.5, % of exposure avoided, kg of CO₂, cigarettes-equivalent, or cost in local currency.                                                                                                                                                                             |
| **Room calculator**            | A deterministic mass-balance model that estimates PM2.5 in the room you sleep in from floor area, window sealing, purifier CADR and indoor smoke, and tells you the purifier size needed to reach the WHO guideline.                                                                                            |
| **Follow-up chat**             | Ask "Is it safe to send my child to school today?" and get an answer that knows your profile and plan.                                                                                                                                                                                                          |
| **Demo mode**                  | Without an API key the app still runs: the room calculator works and the plan shows a clearly labelled example.                                                                                                                                                                                                 |

### How impact is calculated

- **AQI → PM2.5**: piecewise-linear inversion of the US EPA 2024 and India CPCB PM2.5 breakpoints ([`public/js/core/aqi.js`](public/js/core/aqi.js)). The same number means different air on each scale, so the scale is always explicit.
- **Cigarette equivalence**: Berkeley Earth's rule of thumb, 22 µg/m³ PM2.5 breathed for 24 hours ≈ one cigarette.
- **Indoor air**: steady-state single-zone mass balance ([`public/js/core/room.js`](public/js/core/room.js)):

  ```
  C_in = (P · a · C_out + E / V) / (a + k + CADR / V)
  ```

  where P = 0.8 penetration (1.0 with windows open), a = air changes per hour, k = 0.2 h⁻¹ deposition, E = indoor emission (µg/h), V = room volume.

- The server computes these facts itself and gives them to Gemini, so the model reasons from correct numbers instead of guessing them.

## Architecture

```
Browser (vanilla ES modules, no framework)
  ├─ public/js/app.js        entry point: connects the modules below
  ├─ public/js/profile.js    household form: controls, reading, validation, local storage
  ├─ public/js/views.js      header reading and room calculator views
  ├─ public/js/plan-view.js  plan panel and accessible tabs
  ├─ public/js/render.js     plan section rendering (textContent only)
  ├─ public/js/chat.js       follow-up chat
  ├─ public/js/api.js        fetch wrapper with typed errors
  ├─ public/js/dom.js        typed DOM helpers
  └─ public/js/core/*        AQI maths, room model, vocabulary, example plan
                             ↑ shared with the server: one source of truth
Node.js server (zero runtime dependencies)
  ├─ src/server.js           request handler, error mapping, standalone entry point
  ├─ src/routes.js           /api/health, /api/plan, /api/chat
  ├─ src/http.js             JSON bodies, responses, security headers, client IP
  ├─ src/static.js           static files with path-traversal protection
  ├─ src/config.js           environment variables → dependencies
  ├─ src/validation.js       allow-list validation and text sanitising
  ├─ src/prompts.js          system instruction, response schema, prompt building
  ├─ src/gemini.js           Gemini REST client: structured output, model fallback
  ├─ src/plan.js             normalises model output before it reaches the browser
  ├─ src/rateLimit.js        per-client rate limiting
  └─ src/logger.js           structured JSON logs (no request bodies)
Vercel
  ├─ api/{health,plan,chat}.js  serverless routes, all re-exporting api/_handler.js
  └─ vercel.json             serves /public, sets security headers, 120 s function limit
```

The same `createHandler` runs locally (`npm start`), on Vercel and in the Docker image, so every deployment behaves identically and is covered by the same tests.

### API

| Method | Path          | Body                                          | Returns                                                      |
| ------ | ------------- | --------------------------------------------- | ------------------------------------------------------------ |
| GET    | `/api/health` |                                               | `{ ok, mode, model, version }`, where `mode` is live or demo |
| POST   | `/api/plan`   | household profile                             | `{ source, facts, plan }`                                    |
| POST   | `/api/chat`   | `{ question, profile, history, planSummary }` | `{ answer }`                                                 |

Plan and chat responses carry a standard `Server-Timing` header listing every Gemini call behind them (model, status, duration, thinking level), so fallbacks and slow responses are visible in the browser's dev tools; the same details go to the server logs when a call fails.

### Google services used

- **Gemini API** (`gemini-3.5-flash-lite` by default: Google recommends it for new projects, and it returns full plans in about 5 s) with a system instruction and a `responseSchema`, so plans come back as typed JSON rather than free text that has to be scraped. If a model is retired, overloaded or slow, the server moves to the next model (`gemini-3.8-flash`, then `gemini-3.6-flash`): each model gets at most 45 s, and an overloaded one is avoided for 2 minutes, all within one 100 s budget.
- **Google AI Studio** for the API key.
- **Google Cloud Run** as an alternative host: the included `Dockerfile` deploys as-is (see below).

## Run it locally

Requires Node.js 22.9 or newer. The app has no runtime dependencies; `npm install` only adds the development tools (ESLint, Prettier, TypeScript).

```bash
cp .env.example .env        # then paste your key from https://aistudio.google.com/apikey
npm start                   # http://localhost:8080
```

Leave `GEMINI_API_KEY` empty to run in demo mode.

## Deploy to Vercel

1. On [vercel.com/new](https://vercel.com/new), import this GitHub repository. Leave the framework preset as **Other**; `vercel.json` sets everything else (no build step, `public/` as the site, `api/` as functions).
2. Under **Settings → Environment Variables**, add `GEMINI_API_KEY` with your key from [Google AI Studio](https://aistudio.google.com/apikey), for Production and Preview. Optionally add `GEMINI_MODEL`.
3. Deploy, then open `/api/health` on your deployment: it should report `"mode": "live"`.

The key lives only in Vercel's encrypted environment variables and is never sent to the browser.

## Deploy to Cloud Run

```bash
gcloud run deploy smog-season-assistant \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```

Store the key in Secret Manager (`gemini-api-key`) rather than as a plain environment variable.

## Testing

```bash
npm test               # 123 tests with the built-in node:test runner
npm run test:coverage  # with coverage (about 99% of lines, browser modules included)
```

Tests run fully offline and never call the real Gemini API:

- **Server:** the Gemini client takes an injectable `fetch`, so the suite covers request shape, model fallback, overload and timeout handling, error mapping, the HTTP API end to end, validation, prompt construction, plan normalisation, rate limiting (including behind a proxy) and path-traversal attempts.
- **Browser:** the real `index.html` is loaded into [jsdom](https://github.com/jsdom/jsdom) and every front-end module is driven as a visitor would: the form and its validation, saving and restoring the profile, the live header and room calculator, WAI-ARIA tab keyboard behaviour, chat, and the full submit-to-plan flow. A test also proves model output containing HTML is shown as text and never executed.
- **Shared maths:** AQI conversions, bands, cigarette equivalence and the room model.
- **Consistency checks:** the page only sends profiles the server accepts, the Gemini schema never asks for more items than the server keeps, and the Gemini time budget fits inside the Vercel function limit.

CI runs lint, format and type checks, then the tests on Node 22 and 24 on both Ubuntu and Windows.

## Code quality

```bash
npm run lint           # ESLint (recommended rules plus strict equality, no shadowing, no stray console)
npm run format:check   # Prettier
npm run typecheck      # TypeScript checks the JSDoc types in every source file (checkJs)
npm run check          # all three
```

- Every module has one job (see the architecture above) and documents its types with JSDoc, which `tsc` checks.
- Named constants instead of magic numbers; shared vocabulary and maths live in `public/js/core/` and are used by both browser and server.
- `.editorconfig` and `.gitattributes` keep formatting and line endings consistent across editors and operating systems.

## Security

- **API key stays on the server** and is sent to Google in the `x-goog-api-key` header, never in a URL. Error messages never echo it (tested).
- **Strict allow-list validation** for every field; unknown fields are dropped; numbers are range-checked; text is NFKC-normalised, stripped of control and bidi-override characters and length-capped.
- **Prompt-injection hardening**: free-text notes are fenced in `<family_notes>` and the system instruction tells the model to treat them as data.
- **Model output is normalised** on the server (known fields only, capped lengths and counts, enum checks) and rendered with `textContent` only, never `innerHTML`.
- **HTTP hardening**: Content-Security-Policy with `script-src 'self'` and no inline scripts or styles, `frame-ancestors 'none'`, `nosniff`, `no-referrer`, restrictive Permissions-Policy, 16 KB body limit, JSON content-type enforcement, request timeouts.
- **Abuse protection**: per-client rate limiting on AI endpoints with `Retry-After`, bounded memory.
- **Static files**: path traversal (including encoded and backslash variants), dotfiles and unknown file types are refused.
- **Container** runs as the unprivileged `node` user.

## Accessibility

Built to WCAG 2.2 AA:

- Semantic landmarks, a skip link, a real heading hierarchy, and every control labelled.
- WAI-ARIA tabs with roving `tabindex` and Arrow/Home/End keys.
- Live regions announce plan progress, chat replies and calculator results; the plan panel sets `aria-busy` while loading.
- Inline form errors with `aria-invalid` and a `role="alert"` summary.
- Colour is never the only signal: exposure levels are written out, bars carry numeric labels, and the WHO line is described in text.
- Contrast-checked palette in light and dark mode, visible focus rings, 44 px touch targets, `prefers-reduced-motion` and forced-colours support.

## Disclaimer

The assistant gives general guidance, not medical advice. Follow your doctor's advice and local health advisories.

## License

MIT
