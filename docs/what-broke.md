# What broke

Every item here happened while building this. Numbers come from the files in `reports/`. House number 000 is a tenant's real number, hidden.

## 1. The reliable version looked perfect and was not

The first replay of the February 8 storm morning lost 0 calls and made 0 duplicate tickets. One number looked odd: the typical page took 15.5 seconds. The backup that pages someone directly when n8n is slow waits exactly 15 seconds.

So the backup was sending most of the pages. The worker took tickets in groups of 16 and waited for the slowest one in each group. One CRM reply that never came held up 15 other tickets, and the queue ran one to two minutes behind all morning.

I wrote a test that failed because of it, then changed the worker to 16 independent senders. Clearing the queue at the end dropped from 114 seconds to 5. My counter for backup pages was also wrong (it said 0), because the late normal page overwrote the record. That is fixed too.

**Lesson:** a safety net can hide the fault it is covering for. Count how often it is used.

## 2. "We have no heat and I smell gas" was not treated as dangerous

The rule that ignores "no gas smell" saw the word "no" and cancelled the warning. Now a "no" only counts when it sits right next to the hazard. A gas, smoke or carbon monoxide report ends the call at any point and tells the caller to leave and call 911.

## 3. The model invented answers

Asked about a caller who never mentioned who lives at home, the local model filled in `vulnerable: false`. The agent would then have skipped the question about a baby or a sick person. It also answered "no" to yes/no questions nobody had asked.

Now the model's output is checked against the caller's words. A number that was not said is dropped, and silence is never a "no".

## 4. Real people do not talk like test data

I tested on 11 clips of real tenants speaking at public City Council hearings. The first run got 11 of 19 facts right.

| What the tenant said | What went wrong |
|---|---|
| "[house number] Wortman" | Number split in two, and "Wartman" |
| "I am a cancer patient" | Not marked as vulnerable |
| "the heat would not be turned back on" | Not seen as no heat |
| "refuses to bathe in cold water" | Not seen as no hot water |

## 5. The address matcher sent help to the wrong building

On the first pass, 15 of 3,237 real addresses matched the wrong building, and 62 of 250 unregistered addresses were swapped for another one. 222 East 14th Street became 222 **West** 14th. 536A became 536.

Now East never becomes West, a real street with an unknown number is reported as not found, and the exact building wins over a wide address range. I fixed this on one day of complaints and scored it on another; see the README.

## 6. A late retry could undo newer news

If an old update failed and was retried after a newer one, the CRM would go back to the old version. Updates for one building now go out in order.

## 7. My first test was unfair to the simple version

Squeezing a whole day into four minutes sent 25 calls a second. The real peak was about 8 a minute. n8n fell over from a speed that never happened, which would have made the simple version look worse than it is. I stopped that run and replayed the three busiest hours at a rate n8n can handle.

## 8. n8n said it was healthy before it was ready

After a restart, `/healthz` returned OK several seconds before the webhooks existed, so calls got a 404. `/healthz/readiness` is the one to wait for.

## 9. The agent registered, looked healthy, and refused every caller

On the first live call the phone rang and nobody answered. The only clue was one line in the LiveKit server log: "no servers available".

By default LiveKit's agent reports how busy the machine's processor is, and a busy machine gets no calls. Mine was busy with something else. So on a loaded server, callers would hear silence while every health check stays green.

Now the agent reports how many calls it is handling, and one speech model is kept warm. If nobody picks up in 25 seconds, the web page says so and tells the caller to use 311 or 911.

## 10. The caller talked over the question and lost their address

I played a real tenant's recording into a live call. The agent matched "000, Wartman" to 000 Wortman Avenue, Brooklyn and asked "is that right?". The tenant was still talking and said "everyone in 000 building". The agent took the 000 as a new address, threw away the good one and asked again. The ticket was saved without an address.

In another run the model read "it doesn't go back on" as the caller answering "no".

Now repeating the same house number keeps the address, and yes or no comes only from plain rules, never from the model.

## 11. Caller audio was about to leave the building

The LiveKit log showed the agent trying to reach a LiveKit cloud service that judges interruptions. It is on by default. It failed only because I have no account. Interruptions are now judged on the machine.

## 12. A storm of repeat pages starved everyone else

One live test ticket waited 3 minutes 51 seconds, with no errors anywhere. I first thought the sender had frozen. It was busy: the storm replay had left its emergencies unanswered, so the escalation rule was paging all of them again. There were 1,349 events in the queue, and emergencies always go first.

The leftover data was my mistake, but a real storm could do the same. A test showed the urgent ticket going out last of 61. Now one sender always takes the oldest ticket while the rest take the most urgent.

**Lesson:** "no errors" and "working" are different things. Look at what is in the queue before blaming the worker.

## 13. My setup was breaking the simple version for it

With nothing switched off, the simple workflow still lost calls: 4 of 490, and 8 emergencies with no page. That made no sense, so I did not publish it.

The stand-in ticket system ran on Windows while n8n ran in Docker. Calling it directly, 0 of 1,328 requests timed out. Through the link between Docker and Windows, 44 of 1,346 did. The simple workflow has no retries, so every one of those was a lost call that I had caused. Other programs using the processor made it worse.

I moved the stand-ins into Docker next to n8n, and made each run wait until the laptop is idle. With nothing broken, both versions now handle all 490 calls. In the full storm the simple workflow now loses 384 calls instead of 510. Part of that is this fix, and part is that n8n was down for 27 seconds instead of 99.

**Lesson:** test the comparison with nothing broken first. If the weaker side already fails, the test is what is broken.

## Still wrong

- Speech-to-text writes "Wartman" for Wortman. The address matcher recovered this one. It will not recover every misheard street.
- "Our problem is not no heat, we get too much heat" is still read as no heat. It opens a ticket that a person would have to close.
- Addresses with a rear building or an "A" that the city register does not list can match the main building at the same number. That happened to 2 of 1,397 replayed calls.
