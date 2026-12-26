# Solar Rooftop Finder

Type a 6-digit Indian pincode. Get the roofs in that area ranked for solar: usable roof area in
sq ft, system size, yearly units, rupees saved after the PM Surya Ghar subsidy, payback, an
approximate address with a Plus Code, and a public business phone or website where one exists.
Plus an AI summary in English and Hindi. Runs at ₹0 a month on free tiers.

**Live:** https://solar.adityabal.com · **Case study:** https://adityabal.com/projects/solar-rooftop-finder

## How it works

```
browser ──► Cloudflare Pages (web/ + functions/) ──► KV  pin:<pincode>  ── hit ──► result JSON
                     │ miss
                     ├─► D1 build_requests (queued, daily cap 25)
                     └─► GitHub Actions build-pincode.yml
                              └─ pipeline/build_pincode.py
                                   ├─ pincode centre (Dept of Posts, checked against OSM)
                                   ├─ DuckDB over Overture Maps on S3: buildings, places, roads
                                   ├─ NASA POWER sunlight
                                   ├─ solar maths + lead score  (pipeline/data/config.json)
                                   ├─ Workers AI summary, EN + HI, number-checked
                                   └─ writes KV + D1 status
```

The heavy work runs once per pincode in GitHub Actions; every visit after that is one KV read.

<!-- how-i-built-it:start -->
## How I built it

The questions I'd expect with the laptop closed, answered. Also on [adityabal.com](https://adityabal.com/projects/solar-rooftop-finder#how-i-built-it).

### How does it work, end to end?

1. An installer types a 6-digit pincode on solar.adityabal.com, a plain HTML and JavaScript page on Cloudflare Pages.
2. A Pages Function looks the pincode up in Workers KV. If it has been built, the ranked roofs come back in one read.
3. If not, the Function logs the request in D1 and, while under the cap of 25 builds a day, starts the build-pincode GitHub Actions workflow.
4. The Python pipeline finds the pincode's centre, and DuckDB reads only the matching slices of Overture's buildings, places and roads from public S3.
5. It adds NASA POWER sunlight, does the solar maths and scores every roof 0 to 100 (area 40, sunlight 20, public contact 20, commercial 10, payback 10).
6. One Workers AI call (Llama 3.3 70B) turns the computed numbers into an English and Hindi summary. Code checks every number, retries once, then falls back to a template.
7. The top 500 roofs are written to KV through Cloudflare's API. The page polls a status Function until they're ready, then draws the map (MapLibre) and the ranked table.

### Why this stack?

- **Pipeline: Python and DuckDB spatial, run in GitHub Actions.** It runs at ₹0 on free tiers, and the live site only ever reads KV.
- **Building data: Overture Maps footprints, not a model of my own.** Roof detection is already done upstream, for free. My own model would cost imagery licences and months.
- **Front end: Plain HTML and JavaScript on Cloudflare Pages, MapLibre on OpenFreeMap tiles.** Code a reviewer can follow without a framework. An earlier Next.js version is kept under a git tag.
- **Summary model: Llama 3.3 70B on Workers AI, not 8B.** Hindi quality matters, and it's one call per pincode, roughly 150 to 300 neurons, well inside the free 10,000 a day.

### Which database, and why?

- **Workers KV** holds one JSON result per pincode, the top 500 roofs, about 270 KB each. Every visit is a single key read, which keeps traffic inside the free tier however many people come.
- **D1 (solar-db)** holds the build log (pincode, status, error) and opt-in quote requests, each stored with the exact consent text the person agreed to. The build log has to answer questions KV can't: is this pincode already queued, and how many builds ran today against the cap of 25. Leads need a row each, with the consent text beside them. KV stays for what it does best, one fast read per visit.

### Why these design decisions?

- **Precompute once per pincode, never per visitor.** It keeps Workers AI, KV and CPU inside free limits however many people visit. A daily cap keeps it there.
- **An opt-in quote form instead of collecting residents' contacts.** Under the DPDP Act 2023, personal data needs consent. Only public business listings are shown.
- **Nearest named road plus a Plus Code instead of reverse geocoding.** Free geocoders allow about one request a second, and a pincode can hold 20,000 buildings.
- **Check the official pincode centre against one OpenStreetMap lookup per build.** The directory has bad rows: 600132 sits 618 km away in Telangana.
- **The AI writes words, never numbers.** Every number in a summary must match the computed input within 1%, and the pitch may not name a business, after the model once invented that a business already used solar.

### What AI did, and what I decided

Claude Code wrote most of the code, and every commit is co-authored with it. My part was the brief: an installer as the user, ₹0 a month, no residents' personal data, every number traceable. I made the calls in the decisions log, including keeping the score weights after seeing they favour businesses, and I own the evals that check the AI's numbers.

### What I'd change

- Revisit the lead-score weights after installer feedback, because businesses get 30 points no home can earn and crowd homes out of the top 500.
- Enter each state's tariff order by hand instead of national approximate tariffs.
- At 10 times the pincodes, precompute still holds, but the 25-builds-a-day cap and free Actions minutes become the limit, so I'd pre-build pincodes in batches where installers ask for them. With paying installers, I'd let them mark leads as visited and retune the score from what converts, not from my starting weights.
<!-- how-i-built-it:end -->

## Repo

| Path | What |
| --- | --- |
| `pipeline/` | Python pipeline. `build_pincode.py` is the entry point; `lib/` has geo, overture, solar, scoring, address, sunlight, ai_summary, publish. |
| `pipeline/data/` | `config.json` (every assumption), `tariffs.json`, `pincode_centroids.csv`. |
| `web/` | Static site: `index.html`, `app.js`, `styles.css`. No build step. MapLibre on OpenFreeMap tiles. |
| `functions/api/` | Pages Functions: `pincode/[pin]`, `status/[pin]`, `human`, `lead`. |
| `migrations/` | D1 schema. |
| `evals/` | Number-faithfulness cases and roof-area ground truth. |
| `docs/` | PRD, decisions, evals write-up. |

## Run the pipeline locally

```bash
python -m venv pipeline/.venv
```

```bash
pipeline/.venv/Scripts/python -m pip install -r pipeline/requirements.txt
```

```bash
pipeline/.venv/Scripts/python pipeline/build_pincode.py 400703 --out pipeline/out/400703.json
```

On macOS/Linux use `pipeline/.venv/bin/python`. A build takes about 3–6 minutes. Without AI credentials
the summary uses the template. For an AI summary from a laptop, run the local proxy in another terminal
(`npx wrangler dev` in `pipeline/tools/ai-proxy`) and set `AI_PROXY_URL=http://127.0.0.1:8799`.
To publish to KV with your own wrangler login, add `--publish --via wrangler`.

Tests and evals:

```bash
cd pipeline && .venv/Scripts/python -m pytest -q
```

```bash
pipeline/.venv/Scripts/python evals/run_evals.py
```

## Deploy

```bash
npx wrangler pages deploy
```

### One-time setup that needs you

On-demand builds of new pincodes need two tokens. Until they exist the site serves the pre-built pincodes
and says new ones can't be built yet.

1. **Cloudflare API token for GitHub Actions.** Cloudflare dashboard → My Profile → API Tokens → Create
   Token → Custom. Permissions: Account · Workers KV Storage · Edit; Account · D1 · Edit; Account · Workers AI · Read.
   Then in GitHub → Settings → Secrets and variables → Actions:
   - secrets `CF_API_TOKEN` (the token) and `CF_ACCOUNT_ID`
   - variables `KV_NAMESPACE_ID` and `D1_DATABASE_ID` (both in `wrangler.toml`)
2. **GitHub token for the website.** GitHub → Settings → Developer settings → Fine-grained tokens:
   only this repository, permission Actions: Read and write. Then:

   ```bash
   npx wrangler pages secret put GH_TOKEN --project-name solar-rooftop-finder
   ```

3. **Human check on pincode searches.** `wrangler.toml` holds the public site key of the Turnstile widget
   that adityabal.com uses, which also covers this subdomain. Add that widget's secret with
   `npx wrangler pages secret put TURNSTILE_SECRET_KEY --project-name solar-rooftop-finder`, then deploy.
   Until the secret is set, searches work without the check.
4. **Quote form.** With the human check on, set `LEADS_OPEN = "true"` in `wrangler.toml` and deploy.

### Staying at ₹0

Stay on the Workers Free plan with no card on file (over a limit, requests fail instead of billing),
never enable R2, keep the repo public (free Actions minutes), keep the 25 builds/day cap.

See `ATTRIBUTION.md` for data credits and `docs/decisions.md` for why things are the way they are.
