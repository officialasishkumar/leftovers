# Leftovers

A fridge for your half-finished side projects. Type a GitHub name, open the door, and see what you can still make from what is left in there.

![The fridge, open on fly.io's own leftovers](docs/open.png)

**Open it:** SPRITE_URL (it lives on a Fly.io Sprite and is asleep until you open the door)

Built for [Fly.io Hack-mas 2026](https://fly.io/hackmas/): an agent that runs on a Sprite and uses Sprites connectors. It uses two, GitHub and OpenRouter, and holds no key.

## What you do

1. Type a GitHub name, or peek into fly.io's.
2. The door opens on that account's public repositories, shelved by how long they were left: weeks, months, over a year, over three years. Archived ones are in the freezer.
3. Pick one up. You get its real facts (commits, last commit message, how long untouched) and one remark from the cook who lives in the fridge.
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
| The ice tray in the freezer | Checkpoints of the Sprite's own disk. Freezing a box asks for one (`sprite-env checkpoints create`), at most one every ten minutes. |
| The night round | A Sprites automation at 21:30 UTC wakes the fridge, reads its owner's repositories again, notes what turned or was touched, takes a checkpoint and lets the Sprite sleep again. |
| No keys inside | GitHub and the model are reached through connectors at `http://sprite.internal/v1/gateway/...` with no `Authorization` header. The tokens stay in Fly.io's control plane. |
| The plate (press the little display on the freezer door) | These facts as they are right now: which Sprite, which connectors, last sleep, checkpoints, last night round. |

## What the model does and what code does

- **Code decides** what counts as a leftover (public, owned, not a fork), which shelf it is on, which four stand at the front, every count and date, and the facts on a headstone.
- **The model writes** the remark on each box, the recipe card and one line on the headstone. It is given the repository's description, README, file list, recent commit messages and open issue titles. It does not read the code.
- **Every file a recipe card names is checked** against the repository's real file tree before the card is shown. A file that is not there is dropped.
- **When the model cannot be reached** or the budget is spent, labels fall back to plain words written by code, and the counter says the cook has gone home.
- **Budget:** at most 120 model calls an hour, 400 a day and 3,000 a month, whoever is asking, plus per-visitor limits. The counts are kept on disk. The Sprite itself has a spend limit of $1.50 a month and stops there.

## Run it

Node 20 or later. No dependencies.

```sh
git clone https://github.com/officialasishkumar/leftovers && cd leftovers
npm test                       # 18 tests, no network
npm run dev                    # http://localhost:8080, using your own `gh` login for GitHub
FLY_ORG=your-org sh scripts/deploy.sh   # put it on a Sprite
```

Off a Sprite there are no connectors. `npm run dev` reads GitHub with your own `gh` token, and writes plain labels unless you set `LEFTOVERS_MODEL_BASE` and `LEFTOVERS_MODEL_KEY` to an OpenAI-compatible endpoint.

On a Sprite, add the GitHub and OpenRouter connectors once in the Fly.io dashboard and grant them to Sprites whose name starts with `leftovers`. The fridge finds them by asking the gateway (`lib/config.mjs`).

## Limits

- Public repositories only, the 300 most recently pushed.
- A fridge is read from GitHub once and kept for six hours.
- The remarks are jokes written by a model from real facts. The facts are GitHub's; the tone can miss.
- A recipe is advice from a model that has not read the code.
- `lib/taste.mjs` fetches a repository and checks whether it still builds, without running anything the repository wrote. It is not wired to the page: on five real repositories it took between 12 and 84 seconds each.
- Checked by 18 tests, by use, and by four first-look passes from AI helpers shown only screenshots. No person outside the build had tried it when this was written.

## Credits

Built on 1 January 2027, inside the Hack-mas window, with Claude as the coding agent. Typefaces: Kalam and Fredoka (SIL Open Font License), Special Elite (Apache 2.0). MIT licence.
