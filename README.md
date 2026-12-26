# NoHeat Line

**Live site: https://noheat-line.vercel.app**

A phone agent for New York City "no heat" calls. It talks to the tenant, checks the address against the city's building register, decides how urgent the call is, opens one ticket per building, and pages someone. It keeps working when the ticket system, the pager or n8n fails.

Built with LiveKit, n8n, Claude or a local model, Python and Postgres.

**Why this problem.** In October and November 2026 New Yorkers filed 65,089 heat and hot water complaints with 311. 61% came in outside 9 to 5. On February 8, 2026 alone there were 6,118.

## What is real and what is not

| Real | Not real |
|---|---|
| 187,122 registered buildings and 52,403 open heat and hot water violations, from NYC Open Data | The ticket system and pager are small stand-ins I wrote. Nobody is dispatched. |
| Every replayed complaint: its address, time and type | They were not phone calls. 311 does not publish recordings, so the replay starts after the talking. |
| 11 clips of real tenants speaking at public City Council hearings | They were speaking at a hearing, not to this agent. |
| | There are no customers. The outages are ones I caused on purpose. |

No names or audio are stored in this repo, only links to the public hearings and labels. One tenant said their house number, so it appears as 000 here and the tests use a different building.

## Results

**The storm.** The three busiest hours of February 8 (1,397 complaints, 971 buildings) squeezed into 10 minutes. During that time the ticket system went down for a while, 10% of its replies failed, and n8n was killed.

| | Simple n8n workflow | This project |
|---|---|---|
| Calls that never got a ticket | 384 | 0 |
| Emergencies nobody was paged for | 440 of 1,341 | 0 |
| Duplicate tickets | 41 | 0 |
| Wait from call to page, typical / 95th percentile / worst | 0.0 / 0.1 / 1.2 s, counting only pages that were sent | 0.1 / 16.2 / 18.0 s, counting every emergency |
| Calls sent to the wrong building | not checked | 2 |

162 of the 942 pages went out through the backup route that skips n8n. It waits 15 seconds before stepping in, which is why the slowest pages take about 16.

n8n was down for 27.5 seconds in the simple run and 27.6 in this one. Earlier runs on a busy laptop made the simple workflow look worse (479 to 510 calls lost), partly because of my own setup and partly because n8n was slower to restart, so I fixed the setup and ran both again. [What broke](docs/what-broke.md), item 13, has the details.

**One failure at a time.** The busiest hour (490 calls, 468 emergencies) replayed in 3.5 minutes, once for each outage.

| Calls with no ticket / emergencies nobody was paged for | Simple n8n workflow | This project |
|---|---|---|
| Nothing breaks | 0 / 0 | 0 / 0 |
| Ticket system down for 70 seconds | 169 / 160 | 0 / 0 |
| n8n killed and restarted (down 96 and 99 seconds) | 216 / 205 | 0 / 0 |

`eval/quiet.py` starts each run only when the laptop is idle and repeats it if another program interrupts. It decides on processor load alone, never on the result. Two of the four outage recordings had to be repeated once.

**Addresses.** Tuned on February 8, then scored once on January 24, which I had not looked at.

| January 24, 2026 | Result |
|---|---|
| Registered buildings matched correctly | 2,881 of 2,890 |
| Matched to the wrong building | 0 (the other 9 were "not found") |
| Unregistered buildings correctly reported as not found | 154 of 155 |

**Real voices.** 11 clips with 19 facts to catch, passed through a simulated phone line. With the `small.en` speech model the plain rules caught 17. Adding the local model also gave 17, so on these clips the model has not earned its place yet. I fixed bugs using these same clips, so expect worse on new voices.

**Live call.** One tenant's recording was played into a live LiveKit call. The agent found the right building, and when the caller hung up mid-call it still saved an urgent ticket with the right address. It took 10 to 20 seconds to answer, on a busy laptop with no graphics card and the smaller `base.en` speech model. That is far too slow for a real line.

**Not measured:** Claude. The code path exists and is tested with fake replies, but it has never called the real API, so there is no accuracy or cost per call to report.

## The website

`site/` is a Next.js site that shows the storm on a map, replays the outage runs above, and has tools people can use: a building list that checks itself again on each visit, a heat log, a building's two year history, and a storm file for testing other phone agents. It reads the city's records live and needs no keys.

```bash
cd site && npm ci && npm run dev
```

## How it works

```mermaid
flowchart LR
  T[Tenant] --> L[LiveKit agent]
  L --> X[Model picks out facts]
  X --> R[Plain rules decide urgency]
  B[(City building register)] --> R
  R --> P[(Postgres: ticket + outbox)]
  P --> W[Senders with retries] --> N[n8n] --> C[Ticket system]
  N --> G[Pager]
  W -. n8n is slow or down .-> G
```

- **The model never decides anything.** It only fills in a form, and its answers are checked against what the caller said. Urgency comes from [fixed rules](src/noheat/triage.py) based on the city's heat law.
- **Gas, smoke or carbon monoxide ends the call at once** and tells the caller to leave and call 911.
- **A ticket is saved before anything is sent.** The call and its outgoing message are written together, so a crash cannot lose one of them.
- **Repeats are safe.** Every message carries a key, so a retry never makes a second ticket or a second page.
- **Hanging up early still counts.** Whatever was said is saved and marked for a person to check.

[What broke](docs/what-broke.md) lists the 13 things that went wrong while building this, and what is still wrong.

## Run it

You need Docker, [uv](https://docs.astral.sh/uv/) and about 8 GB of free memory.

```bash
docker compose up -d
uv sync
uv run python -m noheat.ingest --day 2026-02-08        # downloads NYC Open Data
uv run python -m piper.download_voices --download-dir data/voices en_US-lessac-medium
```

Open http://localhost:5678 and create the local n8n owner account, then load the workflows:

```bash
for f in errors hardened naive; do docker compose exec n8n n8n import:workflow --input=/workflows/$f.json; done
for id in noheatErrors0001 noheatHardened01 noheatNaive00001; do docker compose exec n8n n8n publish:workflow --id=$id; done
docker compose restart n8n
```

`docker compose` also starts the stand-in ticket system and pager. Start these in three terminals, then open http://localhost:8092 and allow the microphone:

```bash
uv run python -m noheat.tickets                        # sends tickets
uv run python -m noheat.voice dev                      # the agent
uv run uvicorn noheat.web:app --port 8092              # the call page
```

The model is set with `NOHEAT_LLM`:

- `ollama` uses a local `qwen3:4b-instruct`.
- `none` uses the plain rules only.
- `claude` uses the Claude API and bills your account. It uses Claude Opus 5.6, which needs 30-day data retention.

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Repeat the measurements:

```bash
uv run pytest
uv run python eval/replay.py naive
uv run python eval/replay.py hardened                  # clears the ticket tables first
uv run python eval/quiet.py                            # all outage runs and replays, only while the computer is idle
uv run python eval/run_address.py 2026-01-24
uv run python eval/run_speech.py small.en
uv run python eval/live_call.py
```

## Before anyone could rely on this

- Connect a real phone number. LiveKit can take Twilio calls, but I have only tested it from a browser and a script.
- Answer in about a second. That needs a faster machine or hosted speech models.
- Test with new voices, other accents and other languages. It only speaks English today.
- Add sign-in and rate limits to the call page, and replace the development keys.
