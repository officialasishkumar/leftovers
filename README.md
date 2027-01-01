# Leftovers

A fridge for your half-finished side projects. Type a GitHub name, open the door, and see what you can still make from what is left in there.

![The fridge, open on fly.io's own leftovers](docs/open.png)

**Open it:** https://leftovers-63jz.sprites.app (it lives on a Fly.io Sprite and is asleep until you open the door)

Built for [Fly.io Hack-mas 2026](https://fly.io/hackmas/): an agent that runs on a Sprite and uses Sprites connectors. It uses two, GitHub and OpenRouter, and holds no key.

**Film (66 seconds):** https://vimeo.com/1259087205 . Every click in it is a real click on the live Sprite. The 71 seconds the Sprite really slept are cut out; the wake time on the little display is the one it measured.

## What you do

1. Type a GitHub name, or peek into fly.io's.
2. The door opens on that account's public repositories, shelved by how long they were left: weeks, months, over a year, over three years. Archived ones are in the freezer.
3. Pick one up. You get its real facts (commits, last commit message, how long untouched) and one remark from the cook who lives in the fridge.

   ![A box in the hand: its facts, one remark, three fates](docs/held.png)

4. Decide:
   - **Cook.** Put up to three on the counter and press the knob. You get a recipe card for one small thing you could finish: what it becomes, which files to keep, a first step for tonight, three more steps, what to leave out. "Open as a GitHub issue" opens a filled-in new issue on GitHub; you press submit there, or not.
   - **Freeze.** Keep it for later. It moves to the freezer.
   - **Bin.** It gets a small headstone. You can take it back.

Nothing on GitHub is changed by any of this. Your choices stay in your browser.

![A recipe card](docs/card.png)

## Where the Sprite is in it

| In the fridge | On the Sprite |
|---|---|
| The light | The Sprite is awake. About thirty seconds after the last request a Sprite goes to sleep, so the page turns the light off then: that part is the page's guess. The next request wakes it, the Sprite itself reports how long it really slept, and the little display shows that and how long the wake took, timed in your browser. |
| The ice tray in the freezer | Checkpoints of the Sprite's own disk, read from the Sprite's own list (`sprite-env checkpoint list`). Freezing a box asks for one (`sprite-env checkpoint create`), at most one every ten minutes. |
| The night round | A Sprites automation at 21:30 UTC wakes the fridge. It reads its owner's repositories again, notes what turned or was touched, cooks one recipe nobody asked for and leaves the card out, and freezes the disk. A Sprite refuses a checkpoint while its own automation runs, so the round leaves a note and the web server takes the checkpoint seconds after it ends. Then the Sprite sleeps again. |
| No keys inside | GitHub and the model are reached through connectors at `http://sprite.internal/v1/gateway/...` with no `Authorization` header. The tokens stay in Fly.io's control plane. Both connectors are granted only to Sprites whose name starts with `leftovers`. |
| GitHub, read only | The GitHub connector was authorised with the `read:user` scope alone, so it can read public data and nothing private, and it cannot write. The gateway forwards only `/users/*`, `/repos/*`, `/orgs/*` and `/rate_limit`; anything else gets a 403. |
| The cook costs nothing | The model comes through Fly.io's own OpenRouter connector, limited to `/v1/chat/completions` and `/v1/models`. The connector holds no credits, so only OpenRouter's free models can answer. |
| It unplugs itself | From 4 January the night round also reads Fly.io's Hack-mas page and blog. When a line that was not there before names the winners, and the cook can quote it word for word, the fridge closes: every address answers "Closed" and nothing is read or cooked any more (`lib/results.mjs`). A date passing, a page it cannot read or a model that does not answer never closes it. |
| The plate (press the little display on the freezer door) | These facts as they are right now: which Sprite, which connectors, which model last answered, last sleep, checkpoints, last night round. |

Measured on the live Sprite on 1 January 2027: left alone for 75 seconds it had slept 50, and the request that woke it was answered in 3.7 seconds. The remarks for fly.io's own fridge took 7 and 10 seconds, a recipe card between 6 and 13. The night round, started by the automation, re-read 22 boxes, cooked one card and froze checkpoint v5.

## What the model does and what code does

- **Code decides** what counts as a leftover (public, owned, not a fork), which shelf it is on, which four stand at the front, every count and date, and the facts on a headstone.
- **The model writes** the remark on each box, the recipe card and one line on the headstone. It is given the repository's description, README, file list, recent commit messages and open issue titles. It does not read the code.
- **Every file a recipe card names is checked** against the repository's real file tree before the card is shown. A file that is not there is dropped.
- **The cook is a list of free models, asked in order** (`lib/model.mjs`). A free model is often busy: one that refuses rests for a few seconds and the next is asked, and when all are resting the cook waits for the first to wake, inside a limit of about 26 seconds. If a Gemini connector is also connected, it is asked first; a model connector added or removed later is noticed within five minutes, with no restart.
- **When no model answers in time** or the budget is spent, labels fall back to plain words written by code, the page asks for the real ones twice more, and the counter says the cook has gone home.
- **Budget:** at most 120 model calls an hour, 400 a day and 3,000 a month, whoever is asking, plus per-visitor limits. The counts are kept on disk. The Sprite itself has a spend limit of $1.50 a month and stops there.

## Run it

Node 20 or later. No dependencies.

```sh
git clone https://github.com/officialasishkumar/leftovers && cd leftovers
npm test                       # 27 tests, no network
npm run dev                    # http://localhost:8080, using your own `gh` login for GitHub
FLY_ORG=your-org sh scripts/deploy.sh   # put it on a Sprite
```

Off a Sprite there are no connectors. `npm run dev` reads GitHub with your own `gh` token, and writes plain labels unless you set `LEFTOVERS_MODEL_BASE` and `LEFTOVERS_MODEL_KEY` to an OpenAI-compatible endpoint.

On a Sprite, add the GitHub and OpenRouter connectors once and grant them to Sprites whose name starts with `leftovers`. The fridge finds them by asking the gateway (`lib/config.mjs`). `scripts/deploy.sh` does the rest: the `http` service, the public URL, the spend limit and the night round.

## Limits

- Public repositories only, the 300 most recently pushed.
- A fridge is read from GitHub once and kept for six hours.
- The remarks are jokes written by a model from real facts. The facts are GitHub's; the tone can miss.
- A recipe is advice from a model that has not read the code.
- `lib/taste.mjs` fetches a repository and checks whether it still builds, without running anything the repository wrote. On five real repositories it took between 12 and 84 seconds each, so the page never waits for it. The night round can ask a second Sprite to do it (`taster.mjs`, `scripts/deploy-taster.sh`); that second Sprite was not deployed for this entry, so nothing is tasted on the live one.
- The free models are slower than a paid one and sometimes all busy at once. Then you see the plain labels.
- The self-closing was run on the Sprite in look-only mode: with today's pages it stays open, and with a made-up page that names winners it says it would close. It has not met a real results page yet.
- Checked by 27 tests, by use on the live Sprite, and by four first-look passes from AI helpers shown only screenshots. No person outside the build had tried it when this was written.

## Credits

Built on 1 January 2027, inside the Hack-mas window, with Claude as the coding agent. Typefaces: Kalam and Fredoka (SIL Open Font License), Special Elite (Apache 2.0). MIT licence.
