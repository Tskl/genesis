import './style.css';
import { Controller, type Speed } from './controller';
import { creatureName, familyName } from './names';
import { compareSentence, describeCensus, describeRain, headline, seconds } from './outcome';
import { MAX_REPLAY_TICK, decodeReplay, encodeReplay, fingerprint, isReplay, type Replay } from './replay';
import { Camera } from './render/camera';
import { Scene } from './render/scene';
import { paintTerrain, type Terrain } from './render/terrain';
import { OVERVIEW, clientToWorld, nearestWithin } from './render/viewport';
import { DEFAULT_CONFIG as config, DEFAULT_SEED, type Bank } from './sim/config';
import type { World } from './sim/world';
import { Story, countByFamily } from './story';
import { CloudHandle } from './ui/cloud';
import { byId, setText } from './ui/dom';
import { chartScale, drawHistory } from './ui/history';
import { Inspector } from './ui/inspector';
import { drawStream } from './ui/stream';

const PANEL_INTERVAL_MS = 100;
/** Hit radius in screen pixels, generous enough for a fingertip. */
const HIT_RADIUS = { mouse: 24, touch: 36 };
const FOLLOW_ZOOM = 2;
const EVENTS_SHOWN = 6;
const TABLE_ROWS = 12;
/** A run shorter than this restarts without asking. */
const ASK_AFTER_TICKS = 10 * config.ticksPerSecond;
const ASK_MS = 4000;
/** A replay computes in slices this long, so the page can paint and be cancelled. */
const REPLAY_SLICE_MS = 40;

const controller = new Controller(DEFAULT_SEED);
const camera = new Camera();

let painted: { seed: number; terrain: Terrain } | null = null;
function terrain(): Terrain {
  const { seed } = controller.world;
  if (painted?.seed !== seed) painted = { seed, terrain: paintTerrain(seed) };
  return painted.terrain;
}

/** Pairs a world with its map, its record of families and its chart. */
interface Side {
  canvas: HTMLCanvasElement;
  chart: HTMLCanvasElement;
  scene: Scene;
  story: Story;
  world: () => World | null;
  /** Founder of the band under a point in the family chart. */
  bandAt: (x: number, y: number) => number | null;
}

function createSide(suffix: string, world: () => World | null): Side {
  const canvas = byId<HTMLCanvasElement>(`valley${suffix}`);
  return {
    canvas,
    chart: byId<HTMLCanvasElement>(`history${suffix}`),
    scene: new Scene(canvas, controller, camera, world, terrain),
    story: new Story(world() ?? undefined),
    world,
    bandAt: () => null,
  };
}

const main = createSide('', () => controller.world);
const reference = createSide('-twin', () => controller.twin);
reference.scene.draggable = false;
const sides = [main, reference];
const inspector = new Inspector(controller, (id) => choose(id, controller.selection?.world));
const cloud = new CloudHandle(main.canvas, main.scene, controller, moveRain, (event) => pickAt(main, event));

let following = false;
let comparing = false;
let showTicks = false;
/** Null until the visitor picks a chart. Then their choice stays. */
let chartChoice: 'families' | 'banks' | null = null;
/** The two first steps. Each hint goes away once its step has been done. */
const learned = { pick: false, rain: false };
let loading: { cancelled: boolean } | null = null;
/** The run a link opened. Kept until the visitor starts a run of their own. */
let shared: { replay: Replay; exact: boolean } | null = null;

const opposite = (bank: Bank): Bank => (bank === 'west' ? 'east' : 'west');

controller.onTick = (world) => {
  const side = world === controller.world ? main : reference;
  side.scene.noteTick(world);
  side.story.noteTick(world);
  if (world === controller.world) announceTick(world);
};
controller.onReset = (world) => {
  main.story = new Story(world);
  main.scene.reset(world);
  following = false;
  setComparing(false);
};
controller.onTwin = (twin) => {
  if (twin) {
    reference.scene.copyFrom(main.scene, twin);
    reference.story = main.story.fork();
    following = false;
    learned.rain = true;
    if (main.scene.turned) turn(false);
  }
  setComparing(twin !== null);
};

/** Speaks to screen readers about things the visitor caused or is following, never every tick. */
function announce(text: string): void {
  if (!loading) setText('status', text);
}

let mourned: number | null = null;
function announceTick(world: World): void {
  const change = world.rainLog.at(-1);
  if (change?.tick === world.tick) announce(`Rain moved ${change.destination}.`);
  const { selection } = controller;
  if (selection?.diedAt === world.tick && mourned !== selection.creature.id) {
    mourned = selection.creature.id;
    announce(`${creatureName(selection.creature)} died.`);
  }
}

function setComparing(on: boolean): void {
  comparing = on && controller.twin !== null;
  document.body.classList.toggle('comparing', comparing);
  if (!comparing && controller.selection?.world !== controller.world) controller.select(null);
}

function choose(id: number | null, world: World = controller.world): void {
  controller.select(id, world);
  const { selection } = controller;
  if (selection) {
    learned.pick = true;
    announce(`${creatureName(selection.creature)} selected.`);
  } else following = false;
  updatePanels();
}

/** Selects a living member of a family, in the given world or else in the other one. */
function chooseFamily(founderId: number, preferred: World): void {
  const worlds = [preferred, ...sides.map((s) => s.world())];
  for (const world of worlds) {
    const member = world?.creatures.findLast((c) => c.founderId === founderId);
    if (member) return choose(member.id, world!);
  }
}

function moveRain(destination: Bank): void {
  if (loading || controller.world.extinctAt !== null) return;
  // From here on this is the visitor's own run.
  if (controller.replayingTo !== null) closeNotice();
  controller.moveRain(destination);
  updatePanels();
}

/** Selects the creature nearest to a tap, within a comfortable distance. */
function pickAt(side: Side, event: MouseEvent): void {
  const world = side.world();
  if (!world || loading) return;
  const point = clientToWorld(event.clientX, event.clientY, side.canvas.getBoundingClientRect(), side.scene.view);
  const fine = (event as PointerEvent).pointerType === 'mouse';
  const radius = (fine ? HIT_RADIUS.mouse : HIT_RADIUS.touch) / side.scene.view.scale;
  choose(nearestWithin(world.creatures, point, radius)?.id ?? null, world);
}

function aimCamera(): void {
  const { selection } = controller;
  // Stay a moment where a followed creature died, then show the valley again.
  if (selection?.diedAt != null && selection.world.tick - selection.diedAt > 2 * config.ticksPerSecond) {
    following = false;
  }
  if (following && selection) {
    camera.aim({ ...main.scene.positionOf(selection.creature), zoom: FOLLOW_ZOOM }, 380);
  } else camera.aim(OVERVIEW);
}

// ---- What the page says

function updatePanels(): void {
  const { world, twin, playing, speed, selection } = controller;
  const founderId = selection?.creature.founderId ?? null;
  const busy = loading !== null;

  setText('play-label', playing ? 'Pause' : 'Play');
  byId('play').classList.toggle('playing', playing);
  byId<HTMLButtonElement>('play').disabled = busy || controller.over;
  byId<HTMLButtonElement>('step').disabled = busy || playing || controller.over;
  for (const option of [1, 4, 16] as const) {
    byId(`speed-${option}`).setAttribute('aria-pressed', String(speed === option));
  }
  setText('rain-label', `Move rain ${opposite(world.upcomingRain)}`);
  byId<HTMLButtonElement>('rain').disabled = busy || world.extinctAt !== null;
  byId('compare').hidden = twin === null;
  setText('compare', comparing ? 'Hide comparison' : 'Show comparison');
  byId<HTMLButtonElement>('share').disabled = busy;
  byId('zoom').hidden = selection === null || selection.diedAt !== null;
  setText('zoom', following ? 'Zoom out' : 'Zoom in');

  setText('seed', String(world.seed));
  setText('clock', showTicks ? `Tick ${world.tick}` : seconds(world.tick, config.ticksPerSecond));
  byId('paused').hidden = playing;
  setText('paused', controller.over ? 'All creatures have died' : 'Paused');

  setText('weather', describeRain(world, config.ticksPerSecond));
  updateOutcome(founderId);
  updateHint(founderId);
  byId('empty').hidden = world.extinctAt === null;
  byId('empty-twin').hidden = !twin || twin.extinctAt === null;

  drawCharts(founderId);
  updateReplayProgress();
  updateFamilyList(founderId);
  updateTable();
  showEvents(founderId);
  inspector.update();
}

function updateOutcome(founderId: number | null): void {
  const { world, twin } = controller;
  const here = headline(world, founderId);
  setText('value', here.value);
  setText('value-label', here.label);
  setText('census', describeCensus(world));
  byId('sentence').hidden = !comparing;
  if (!comparing || !twin) return;
  const there = headline(twin, founderId);
  setText('value-twin', there.value);
  setText('value-label-twin', there.label);
  setText('census-twin', describeCensus(twin));
  setText('sentence', compareSentence(world, twin, founderId));
}

/** One prompt at a time, beside the cloud. */
function updateHint(founderId: number | null): void {
  const { world } = controller;
  let text = '';
  if (cloud.held) {
    text = cloud.over === world.upcomingRain
      ? 'Take it to the other bank'
      : `Let go to move the rain ${cloud.over}`;
  } else if (!learned.rain && founderId !== null) {
    text = `Drag the cloud across the river. What happens to the ${familyName(founderId)} family?`;
  } else if (!learned.rain && !learned.pick) text = 'Pick a creature to follow its family.';
  setText('hint', text);
  byId('hint').hidden = text === '' || following || loading !== null;
}

function drawCharts(founderId: number | null): void {
  const shown = comparing ? sides : [main];
  const worlds = shown.map((s) => s.world()!);
  const scale = chartScale(worlds);
  const changes = controller.world.rainLog;
  // The first question after moving the rain is where everyone lives.
  const mode = chartChoice ?? (changes.length > 0 ? 'banks' : 'families');
  byId('show-families').setAttribute('aria-pressed', String(mode === 'families'));
  byId('show-banks').setAttribute('aria-pressed', String(mode === 'banks'));
  setText('chart-title', describeRain(controller.world, config.ticksPerSecond));
  shown.forEach((side, i) => {
    const marks = { changes, applied: side === main };
    if (mode === 'families') {
      side.bandAt = drawStream(side.chart, side.story, worlds[i], scale, marks, founderId);
    } else {
      side.bandAt = () => null;
      drawHistory(side.chart, worlds[i], scale, marks);
    }
    side.chart.style.cursor = mode === 'families' ? 'pointer' : '';
  });
}

/** The keyboard way into the family chart. Left alone while someone is using it. */
function updateFamilyList(founderId: number | null): void {
  const select = byId<HTMLSelectElement>('family');
  if (document.activeElement === select) return;
  const here = countByFamily(controller.world);
  const there = comparing ? countByFamily(controller.twin!) : null;
  const size = (id: number): number => (here.get(id) ?? 0) + (there?.get(id) ?? 0);
  const ids = [...new Set([...here.keys(), ...(there?.keys() ?? [])])].sort((a, b) => size(b) - size(a) || a - b);
  const options = ids.map((id) => {
    const counts = there ? `${here.get(id) ?? 0} here, ${there.get(id) ?? 0} reference` : String(here.get(id));
    return [String(id), `${familyName(id)}: ${counts}`];
  });
  const gone = founderId !== null && !ids.includes(founderId);
  if (founderId === null) options.unshift(['', 'Choose']);
  if (gone) options.unshift([String(founderId), `${familyName(founderId)}: died out`]);
  const key = options.flat().join('|');
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  }
  select.value = founderId === null ? '' : String(founderId);
}

/** The charts as text, at a readable number of moments. Built only while it is open. */
function updateTable(): void {
  if (!byId<HTMLDetailsElement>('table').open) return;
  const worlds = comparing ? [controller.world, controller.twin!] : [controller.world];
  const { history } = worlds[0];
  const every = Math.ceil(history.length / TABLE_ROWS);
  const row = (cells: (string | number)[], tag: 'td' | 'th'): HTMLTableRowElement => {
    const element = document.createElement('tr');
    element.append(...cells.map((cell) => {
      const node = document.createElement(tag);
      node.textContent = String(cell);
      return node;
    }));
    return element;
  };
  const names = ['alive', 'west', 'river', 'east'];
  byId('table-head').replaceChildren(row(
    ['Time', ...worlds.flatMap((_, i) => names.map((n) => (i === 0 ? n : `${n}, reference`)))], 'th',
  ));
  const picked = history.map((_, i) => i).filter((i) => i % every === 0 || i === history.length - 1);
  byId('table-body').replaceChildren(...picked.map((i) => row([
    `${history[i].tick / config.ticksPerSecond} s`,
    ...worlds.flatMap(({ history: h }) => [h[i].alive, h[i].west, h[i].river, h[i].east]),
  ], 'td')));
}

/** The latest events in the main valley: the larger families, and the selected one. */
function showEvents(founderId: number | null): void {
  const events = main.story.moments
    .filter((m) => m.notable || m.founderId === founderId)
    .slice(-EVENTS_SHOWN)
    .reverse();
  byId('no-events').hidden = events.length > 0;
  const list = byId('events');
  const key = events.map((e) => e.id).join();
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(...events.map((event) => {
    const item = document.createElement('li');
    const time = document.createElement('span');
    time.textContent = `${Math.round(event.tick / config.ticksPerSecond)} s`;
    item.append(time, event.text);
    return item;
  }));
}

// ---- Replay links

function currentReplay(): Replay {
  const { world, selection } = controller;
  const rain = world.rainLog.slice();
  // A change made while paused has not happened yet, but it belongs to what is on screen.
  if (world.upcomingRain !== world.rain) rain.push({ tick: world.tick + 1, destination: world.upcomingRain });
  return {
    seed: world.seed,
    rain,
    tick: world.tick,
    pick: selection && { id: selection.creature.id, reference: selection.world !== world },
    check: fingerprint(world),
  };
}

async function share(): Promise<void> {
  if (controller.world.tick > MAX_REPLAY_TICK) {
    notify('This run is over 30 minutes long, which is too much to replay from a link.');
    return;
  }
  const { origin, pathname, hostname } = window.location;
  const url = origin + pathname + encodeReplay(currentReplay());
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  byId('link-box').hidden = true;
  try {
    await navigator.clipboard.writeText(url);
    notify(local ? 'Link copied. It only opens on this computer until the page is published.' : 'Link copied.');
  } catch {
    const field = byId<HTMLInputElement>('link');
    byId('link-box').hidden = false;
    field.value = url;
    field.focus();
    field.select();
    announce('The browser blocked copying. The link is selected, ready to copy.');
  }
}

/** A line above the map, with an optional action. All text is set as text, never as markup. */
function notify(text: string, action?: { label: string; run: () => void }): void {
  byId('notice').hidden = false;
  byId('progress').hidden = true;
  setText('notice-text', text);
  const button = byId<HTMLButtonElement>('notice-action');
  setText('notice-action', action?.label ?? 'Close');
  button.onclick = action?.run ?? closeNotice;
  announce(text);
}

function closeNotice(): void {
  byId('notice').hidden = true;
}

function showProgress(share: number): void {
  byId('progress').hidden = false;
  byId<HTMLProgressElement>('progress').value = share;
}

function updateReplayProgress(): void {
  const target = controller.replayingTo;
  if (target !== null && !loading) showProgress(controller.world.tick / Math.max(1, target));
}

function startFresh(seed: number): void {
  if (loading) loading.cancelled = true;
  loading = null;
  shared = null;
  if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
  closeNotice();
  byId('link-box').hidden = true;
  controller.reset(seed);
  updatePanels();
}

/** Recomputes a shared run up to its tick, then waits there, paused. */
async function openReplay(fragment: string): Promise<void> {
  if (loading) loading.cancelled = true;
  const result = decodeReplay(fragment);
  if (!result.ok) {
    startFresh(DEFAULT_SEED);
    controller.pause();
    notify(`This replay cannot be opened. ${result.reason}`, {
      label: 'Start a new run',
      run: () => { closeNotice(); controller.play(); updatePanels(); },
    });
    updatePanels();
    return;
  }
  const { replay } = result;
  const job = { cancelled: false };
  loading = job;
  shared = { replay, exact: false };
  notify('Computing the shared run', { label: 'Cancel', run: () => startFresh(DEFAULT_SEED) });
  controller.replay(replay);
  controller.pause();
  updatePanels();

  while (controller.replayingTo !== null && !controller.over) {
    const until = performance.now() + REPLAY_SLICE_MS;
    while (controller.replayingTo !== null && !controller.over && performance.now() < until) controller.stepOnce();
    showProgress(controller.world.tick / Math.max(1, replay.tick));
    await new Promise((resolve) => { window.setTimeout(resolve, 0); });
    if (job.cancelled) return;
  }
  loading = null;
  learned.rain = true;
  shared.exact = fingerprint(controller.world) === replay.check;
  showSharedMoment();
  updatePanels();
}

/** The run stands at the exact tick that was shared. */
function showSharedMoment(): void {
  if (!shared || loading) return;
  const when = seconds(controller.world.tick, config.ticksPerSecond).replace(' ', '\u00a0');
  const caveat = 'This browser reached a different state from the one that made the link, so the counts may not match.';
  notify(
    `Paused at the shared moment, ${when}. ${shared.exact ? 'Press Play to continue.' : caveat}`,
    { label: 'Replay from the start', run: replayFromStart },
  );
}
controller.onScriptEnd = showSharedMoment;

/** Plays the shared run again and stops where it was shared, on the same creature and family. */
function replayFromStart(): void {
  if (!shared) return;
  const { replay } = shared;
  const { selection, world } = controller;
  const pick = selection
    ? { id: selection.creature.id, reference: selection.world !== world }
    : replay.pick;
  controller.replay({ ...replay, pick }, selection?.creature.founderId ?? null);
  if (controller.replayingTo !== null) {
    notify(`Replaying the shared run. It stops at ${seconds(replay.tick, config.ticksPerSecond)}.`, {
      label: 'Start again', run: replayFromStart,
    });
  }
  updatePanels();
}

// ---- Controls

function on(id: string, action: () => void): void {
  byId(id).addEventListener('click', (event) => {
    action();
    updatePanels();
    // After a mouse or touch press, hand the keyboard back so Space pauses the world.
    if (event.detail > 0) (event.currentTarget as HTMLElement).blur();
  });
}

/** Asks once more before throwing away a run. The first press only changes the label. */
function onConfirmed(id: string, question: string, action: () => void): void {
  const button = byId(id);
  const label = button.textContent!;
  let asked = 0;
  const settle = (): void => {
    asked = 0;
    button.textContent = label;
    button.classList.remove('asking');
  };
  button.addEventListener('click', () => {
    const now = performance.now();
    const risky = controller.world.tick > ASK_AFTER_TICKS || controller.twin !== null;
    // A double click is one intention, not a question and its answer.
    if (asked > 0 && now - asked < 400) return;
    if (!risky || asked > 0) {
      settle();
      action();
      updatePanels();
      return;
    }
    asked = now;
    button.textContent = question;
    button.classList.add('asking');
    announce(`${question} Press again to confirm.`);
    window.setTimeout(() => { if (asked === now) settle(); }, ASK_MS);
  });
  button.addEventListener('blur', settle);
}

function turn(on: boolean): void {
  main.scene.turned = on;
  document.body.classList.toggle('turned', on);
  byId('turn').setAttribute('aria-pressed', String(on));
  main.scene.resize();
}

on('play', () => controller.togglePlay());
on('step', () => controller.stepOnce());
for (const option of [1, 4, 16] as Speed[]) on(`speed-${option}`, () => { controller.speed = option; });
on('rain', () => moveRain(opposite(controller.world.upcomingRain)));
onConfirmed('repeat', 'Restart this seed?', () => startFresh(controller.world.seed));
onConfirmed('new-seed', 'Leave this run?', () => startFresh(1 + Math.floor(Math.random() * 99_999)));
on('next', () => {
  controller.selectNext();
  choose(controller.selection?.creature.id ?? null, controller.selection?.world);
});
on('clear', () => choose(null));
on('zoom', () => { following = !following; });
on('compare', () => setComparing(!comparing));
on('clock', () => { showTicks = !showTicks; });
on('share', () => { void share(); });
on('turn', () => turn(!main.scene.turned));
on('show-families', () => { chartChoice = 'families'; });
on('show-banks', () => { chartChoice = 'banks'; });
byId('table').addEventListener('toggle', updateTable);
byId<HTMLInputElement>('trails').addEventListener('change', (event) => {
  for (const side of sides) side.scene.showTrails = (event.target as HTMLInputElement).checked;
});
byId<HTMLSelectElement>('family').addEventListener('change', (event) => {
  const { value } = event.target as HTMLSelectElement;
  if (value) chooseFamily(Number(value), controller.world);
});

for (const side of sides) {
  side.canvas.addEventListener('click', (event) => pickAt(side, event));
  side.chart.addEventListener('click', (event) => {
    const box = side.chart.getBoundingClientRect();
    const founderId = side.bandAt(event.clientX - box.left, event.clientY - box.top);
    if (founderId !== null) chooseFamily(founderId, side.world()!);
  });
  new ResizeObserver(() => {
    side.scene.resize();
    side.scene.draw(0);
  }).observe(side.canvas);
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !cloud.held) choose(null);
  const target = event.target as HTMLElement;
  // Space keeps its own meaning on every focused control.
  if (event.code !== 'Space' || target.closest('button, input, select, textarea, summary, a')) return;
  event.preventDefault();
  if (event.repeat || loading) return;
  controller.togglePlay();
  updatePanels();
});

// A hidden tab pauses the world. It resumes on return only if it was running before.
let resumeOnReturn = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resumeOnReturn = controller.playing;
    controller.pause();
  } else if (resumeOnReturn) controller.play();
  updatePanels();
});

window.addEventListener('hashchange', () => {
  if (isReplay(window.location.hash)) void openReplay(window.location.hash);
});

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const applyMotion = (): void => {
  for (const side of sides) side.scene.reducedMotion = calm.matches;
};
calm.addEventListener('change', applyMotion);
applyMotion();

// Turning the map is a portrait option. Leave it when the screen becomes wide.
const portrait = window.matchMedia('(max-width: 760px) and (orientation: portrait)');
portrait.addEventListener('change', () => {
  if (!portrait.matches && main.scene.turned) turn(false);
});

main.scene.reset(controller.world);
main.scene.resize();
if (isReplay(window.location.hash)) void openReplay(window.location.hash);

let previous = performance.now();
let panelsAt = -Infinity;
function frame(now: number): void {
  const elapsed = now - previous;
  previous = now;
  requestAnimationFrame(frame);
  // While a replay computes, the last picture stays and all the time goes to the simulation.
  if (loading) return;
  controller.advance(elapsed);
  aimCamera();
  if (calm.matches) camera.jump();
  else camera.update(elapsed);
  main.scene.draw(elapsed);
  if (comparing) reference.scene.draw(elapsed);
  cloud.update();
  placeHint();
  if (now - panelsAt >= PANEL_INTERVAL_MS) {
    panelsAt = now;
    updatePanels();
  }
}

/** Keeps the hint on the open side of the cloud, inside the map. */
function placeHint(): void {
  const hint = byId('hint');
  const box = main.scene.cloudBox();
  if (hint.hidden || !box) return;
  const width = main.canvas.clientWidth;
  const left = box.x < width / 2;
  hint.style.left = left ? `${box.x + box.width / 2 + 10}px` : '';
  hint.style.right = left ? '' : `${width - box.x + box.width / 2 + 10}px`;
  hint.style.top = `${Math.max(6, box.y - 22)}px`;
}
requestAnimationFrame(frame);
