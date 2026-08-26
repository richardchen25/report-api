# report-api

A small HTTP API where I keep the slow work out of the request.

`POST /reports` does not build the report. It writes down that you asked for one, hands
the job off to [Inngest](https://www.inngest.com/), and answers `202 Accepted` in a few
milliseconds. The report itself takes about 8 seconds and runs in the background. You
find out when it is done by polling `GET /reports/:id` until `status` changes from
`pending` to `done`.

That is the whole idea: **accept fast, work slow, report separately.**

## How to run it

You need two terminals. The API and the Inngest dev server both have to be running, since
the dev server is what finds my functions, delivers events, and gives me the dashboard.

```bash
npm install
```

**Terminal 1 — the API** (listens on `:3000`):

```bash
node index.js
```

**Terminal 2 — the Inngest dev server** (dashboard on http://localhost:8288):

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

The `-u` flag points the dev server at my app's serve handler, which I mounted at
[`/api/inngest`](index.js#L11). That is how the three functions below get registered.

> **Reports live in memory.** I store them in a plain `Map` in [src/store.js](src/store.js).
> If I restart the API, every report is gone and old ids start returning `404`. I did it
> this way on purpose for this exercise; a real version would use a database.

## Endpoints

| Method | Path            | What it does |
| ------ | --------------- | ------------ |
| `GET`  | `/health`       | Liveness check. Always returns `200 {"status":"ok"}`. |
| `POST` | `/reports`      | Takes `{"topic": "..."}`. Validates it, stores a `pending` record, emits `report/requested`, and returns `202` with the new `id`. Returns `400` if `topic` is missing. |
| `GET`  | `/reports/:id`  | Returns the current record: `pending` while the job runs, then `done` with a `result`. Returns `404` if the id is unknown. |

## Background functions

| Function | Trigger | What it does |
| -------- | ------- | ------------ |
| `say-hello` | event `test/hello` | My Stage 1 smoke test. Sleeps 5s and returns a string, which proves the app is connected and the dev server can invoke it. |
| `make-report` | event `report/requested` | The real work. Sleeps 8s, then builds the report and writes it back to the store as `done`. `retries: 2`. |
| `heartbeat` | cron `* * * * *` | Runs on a schedule with no event behind it. Counts `pending` / `done` / `failed` in the store and logs the tally. |

## Proof

The `202` comes back in **6ms**, even though the report itself takes 8 seconds.

```
$ curl -s -w '\n--- time_total: %{time_total}s\n' \
    -X POST localhost:3000/reports \
    -H 'Content-Type: application/json' \
    -d '{"topic":"cats"}'

--- time_total: 0.006294s
{"id":"0bc4a075-3a1d-4172-8921-fca05e07891f","status":"pending"}
```

If I poll immediately, the job has barely started:

```
$ curl -s localhost:3000/reports/0bc4a075-3a1d-4172-8921-fca05e07891f
{"id":"0bc4a075-3a1d-4172-8921-fca05e07891f","topic":"cats","status":"pending"}
```

If I poll again after ten seconds, the background function has finished and written its
result back into the store:

```
$ curl -s localhost:3000/reports/0bc4a075-3a1d-4172-8921-fca05e07891f
{"id":"0bc4a075-3a1d-4172-8921-fca05e07891f","topic":"cats","status":"done",
 "result":"Report about cats: 42 things found.",
 "finished_at":"2026-08-26T01:54:51.840Z"}
```

It is the same id the whole way through, and nothing about the second request is slow.
The waiting happened somewhere else.

## Stage 3 — wrong input vs. wrong moment

Wrong input gets caught at the door. A `POST /reports` with no `topic` never becomes a
job at all. My [handler rejects it synchronously](index.js#L18-L20), before any id is
created and before any event is sent:

```
$ curl -s -i -X POST localhost:3000/reports -H 'Content-Type: application/json' -d '{}'
HTTP/1.1 400 Bad Request
{"error":"topic is required"}
```

Wrong moment cannot be caught. If the work fails after the `202` has already gone out,
which is what the `fail` topic in [src/functions.js](src/functions.js#L20-L22) does by
throwing inside `build-report`, there is no longer an open HTTP request to return an
error on. The caller already got their `202` and moved on. So the failure shows up in the
two places that are still listening: Inngest retries the step (`retries: 2`, so three
attempts total, then a function error), and the record simply never changes to `done`.

That is the tradeoff I make by returning early. I get a 6ms response, but I give up the
ability to tell the caller in that response that anything went wrong. Validation is the
last moment where I can still say no.

## Stage 4 — cron

The five fields are minute, hour, day-of-month, month, and day-of-week (`0` is Sunday).
`*` means "every," so building a schedule comes down to pinning the fields I care about
and leaving the rest as `*`.

| Expression | Meaning |
| ---------- | ------- |
| `0 8 * * *` | Every day at 08:00. The minute and hour are pinned, while day-of-month, month, and day-of-week are all `*`, so nothing restricts which day it runs on and it runs on all of them. |
| `0 22 * * 0` | Every Sunday at 22:00. The minute and hour are pinned the same way, but the last field is set to `0`, which narrows the seven daily runs down to the one that falls on a Sunday. |

The two only differ by one field, so going from "every day" to "every Sunday" is not a
different kind of schedule, just a tighter day-of-week.

The one this project actually runs is `* * * * *` on `heartbeat`, with nothing pinned at
all, so it fires every minute.

## Dashboard

A successful `make-report` run. It took 8.154s total, and almost all of that is the
`do-the-slow-work` sleep, since `build-report` itself takes 1ms. The event payload on the
right carries the report `id` and `topic`:

![make-report run trace](screenshots/make-report-success.png)

A failing run with `topic: "fail"`. Inngest retried `build-report` three times, attempt 0
and then two retries with a backoff that visibly widens, before giving up with a function
error:

![make-report retries](screenshots/make-report-retries.png)

The cron function needs no caller. Here is `heartbeat` completing once a minute on its
own:

![heartbeat cron runs](screenshots/heartbeat-cron.png)
