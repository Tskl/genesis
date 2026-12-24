# Genesis: The River Experiment

Move the rain to the other side of a river and compare what happens to the creatures there with the same valley left alone.

**[Open the live demo](https://tskl.github.io/genesis/)** or [go straight to the moment in the picture](https://tskl.github.io/genesis/#replay=1&seed=42&rain=310e&tick=1780&pick=82&check=8d9a35ba).

![Two maps of the same valley at 59.3 seconds. On the left the rain moved east at 10.3 seconds and the Vetch family has 17 living members. On the right the rain stayed west and the family has 5.](docs/comparison.png)

*Seed 42, rain moved on tick 310, observed at tick 1,780 with version 1 of the rules. The same counts are checked in `tests/twin.test.ts`.*

## In 20 seconds

1. Pick a creature. Its family is circled on the map.
2. Drag the cloud across the river, or press **Move rain east**. A second map opens where the rain stays west.
3. Press **16×** and watch the two counts under the maps.
4. Press **Copy replay link** to share that exact moment.

Space pauses. The cloud, the creatures and the charts can all be reached from the keyboard.

## Run it

Requires Node 22.12 or newer.

```sh
npm ci
npm run dev         # development server
npm test            # behavioral tests, single run
npm run build       # type-check and production build in dist/
npm run preview     # serve the production build
npm run experiment  # five seeds, two conditions, no browser
```

Asset paths are relative, so `dist/` also works under a subpath such as GitHub Pages.

## How a creature works

A creature has 62 inherited numbers: the weights and biases of a neural network with 7 inputs, 6 hidden neurons and 2 outputs. It senses fruit in three directions, water at three points and its own energy. The outputs set how sharply it turns and how fast it swims. See [`src/sim/brain.ts`](src/sim/brain.ts).

The network never changes during a life. A creature with enough energy splits in two, and each number in the child has a 12% chance of a small random change. No score rewards good foragers. Families grow when their members find enough fruit to split.

The rules are in [`src/sim/world.ts`](src/sim/world.ts) and the parameters in [`src/sim/config.ts`](src/sim/config.ts). The simulation runs at 30 fixed ticks per simulated second and knows nothing about the page that draws it.

## How the comparison works

When the rain first moves, `World.fork` copies the whole valley, including the position of every random stream. The copy is the reference, and its rain never moves, even if you move yours again. Both valleys then advance tick by tick together. Families are matched by the ID of their founder.

Food draws are spent even when the valley is full of fruit. The two valleys therefore see the same sequence of food draws, and only the bank differs.

## The experiment

`npm run experiment` runs five seeds twice for 5,400 ticks. In one run the rain moves east before tick 1,801. Pairs are checked for identical state up to tick 1,800.

East bank share of living creatures at tick 5,400:

| Seed | Rain stays west | Rain moves east | First-time eastward crossers after tick 1,800, rain moved |
| ---: | ---: | ---: | ---: |
| 42 | 17.6% | 72.0% | 3 |
| 7 | 9.7% | 96.8% | 0 |
| 2027 | 22.6% | 77.2% | 12 |
| 123 | 15.2% | 66.7% | 3 |
| 867 | 25.0% | 82.1% | 0 |

The share rose in all five pairs. In seeds 7 and 867 no new creature crossed eastward after the change, so new crossers cannot explain the shift there. More creatures on one bank does not show that they learned to cross. Whether descendants forage better is a separate question that needs a test on unseen maps, which this project does not have yet.

A crosser is a creature seen on the dry west bank and later on the dry east bank. Each one counts once per direction.

## Replay links

A link holds the seed, the rules version, the rain changes with their ticks, the tick to stop at and the selected creature. The page computes everything else again and pauses on the shared tick. **Replay from the start** plays the same run, stays with the same family and stops at the same tick. Links go up to 30 simulated minutes.

## Same run in every browser

JavaScript does not say how accurate `Math.sin`, `Math.cos` and `Math.tanh` must be, and engines disagree on the last digit. Here that was enough to matter. For seed 42, Node 22 and Chromium 159 placed one fruit 6 × 10⁻¹⁴ units apart before anything moved, and by tick 1,518 a creature ate a fruit in one that it missed in the other.

The simulation now uses its own versions in [`src/sim/math.ts`](src/sim/math.ts). They are built from basic arithmetic, which the language does fix exactly, and return the closest possible double. All ten runs of the experiment end in the same state, bit for bit, in Node 22, Chromium 159, WebKitGTK 2.52 and SpiderMonkey, the engine of Firefox.

A replay link also carries a fingerprint of the original state, and the page says so if a browser ever arrives at a different one.

## Limitation

Five seeds are few, and the world is synthetic. The counts describe these runs. They do not say how often a rain change would have the same effect.

## License

[MIT](LICENSE)
