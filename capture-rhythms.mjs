#!/usr/bin/env node
/**
 * Batch MIDI capture from a WERSI Drum Composer CX 5.
 *
 * The CX 5 has no memory dump, so rhythms can only be archived by recording them
 * in real time from MIDI OUT. This tool acts as MIDI clock master, selects rhythms
 * with Program Change on channel 15, records the incoming percussion notes and
 * writes one .mid file per rhythm with INTRO / MAIN / BREAK / ENDING markers.
 *
 * Requires the CX 5 to be in `SM + TR Instr. MIDI` mode (display: MSYT).
 * See README.md for wiring and panel setup.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Input, Output } from '@julusian/midi';

const PPQN = 24; // CX 5 follows standard 24 pulses per quarter note
const OUT_PPQN = 480; // resolution of the written .mid files
const PC_CHANNEL = 15; // 1-based default, per manual: Program Change on MIDI channel 15
const SOFTWARE_PORT = /microsoft gs wavetable|microsoft midi mapper|midi mapper/i;
const SECTIONS = ['intro', 'main', 'break', 'ending'];
const INTERACTIVE = process.stdin.isTTY === true;

const delay = (ms) => sleep(ms);

// ------------------------------------------------------------------ rhythm list

/**
 * The 64 factory rhythms, in the order of the manual appendix
 * (`Appendix Rhythm List and Default Tempos`). `n` is the ordinal used by `--rhythms`.
 *
 * Field order: name, panel button, fixed-rhythm group (1|2), SELECTOR lit, default BPM,
 * beats per bar (omitted = 4/4).
 */
const FACTORY_RHYTHMS = [
  ['Disco 1', 15, 1, false, 110],
  ['Disco 1', 15, 2, false, 140],
  ['Disco 2', 15, 1, true, 110],
  ['Disco 2', 15, 2, true, 140],
  ['Disco 3', 16, 1, false, 109],
  ['Disco 3', 16, 2, false, 126],
  ['L-Disco', 16, 1, true, 110],
  ['Disco 4', 16, 2, true, 126],
  ['Beat', 17, 1, false, 120],
  ['Beat 1', 17, 2, false, 117],
  ['Funk', 17, 1, true, 110],
  ['Beat 2', 17, 2, true, 117],
  ['Rock 1', 18, 1, false, 110],
  ['Funk 1', 18, 2, false, 104],
  ['Rock 2', 18, 1, true, 110],
  ['Disco Samba', 18, 2, true, 120],
  ['Reggae 1', 19, 1, false, 90],
  ['Disco Reggae', 19, 2, false, 174],
  ['Reggae 2', 19, 1, true, 90],
  ['Disco Funk', 19, 2, true, 143],
  ['Twist 1', 20, 1, false, 106],
  ['Twist 1', 20, 2, false, 175],
  ['Twist 2', 20, 1, true, 106],
  ['Twist 2', 20, 2, true, 175],
  ['Tango', 21, 1, false, 122],
  ['Tango', 21, 2, false, 125],
  ['6/8 March', 21, 1, true, 133, 3],
  ['German March', 21, 2, true, 130],
  ['March 1', 22, 1, false, 118],
  ['Polka', 22, 2, false, 122],
  ['March 2', 22, 1, true, 118],
  ['Western March', 22, 2, true, 138],
  ['Rumba', 27, 1, false, 123],
  ['Paso Doble', 27, 2, false, 126],
  ['Bosanova', 27, 1, true, 143],
  ['Bosanova', 27, 2, true, 169],
  ['Calypso', 28, 1, false, 126],
  ['Dixie 1', 28, 2, false, 109],
  ['Bajon', 28, 1, true, 125],
  ['Dixie 2', 28, 2, true, 109],
  ['Cha Cha', 29, 1, false, 121],
  ['Cha Cha', 29, 2, false, 120],
  ['Beguine', 29, 1, true, 120],
  ['Beguine', 29, 2, true, 120],
  ['Samba', 30, 1, false, 122],
  ['Samba', 30, 2, false, 132],
  ['Mambo', 30, 1, true, 122],
  ['Limbo', 30, 2, true, 133],
  ['Slow Rock', 31, 1, false, 78],
  ['Slow Rock', 31, 2, false, 69],
  ['Ballad', 31, 1, true, 78],
  ['5/4', 31, 2, true, 168, 5],
  ["Rock'n'R", 32, 1, false, 104],
  ["Rock'n'R", 32, 2, false, 94],
  ['Shuffle', 32, 1, true, 105],
  ['Shuffle', 32, 2, true, 94],
  ['Swing', 33, 1, false, 98],
  ['Swing', 33, 2, false, 97],
  ['Foxtrot', 33, 1, true, 100],
  ['Foxtrot', 33, 2, true, 96],
  ['Waltz', 34, 1, false, 148, 3],
  ['Waltz', 34, 2, false, 189, 3],
  ['Jazz Waltz', 34, 1, true, 147, 3],
  ['Slow Waltz', 34, 2, true, 97, 3],
].map(([name, button, rh, selector, bpm, beats = 4], index) => ({
  n: index + 1,
  name,
  button,
  rh,
  selector,
  bpm,
  beats,
}));

const BUTTON_LABELS = {
  15: 'DISCO 1 / DISCO 2',
  16: 'DISCO 3 / L-DISCO',
  17: 'BEAT / FUNK',
  18: 'ROCK 1 / ROCK 2',
  19: 'REGGAE 1 / REGGAE 2',
  20: 'TWIST 1 / TWIST 2',
  21: 'TANGO / 6-8 MARCH',
  22: 'MARCH 1 / MARCH 2',
  27: 'RUMBA / BOSANOVA',
  28: 'CALYPSO / BAJON',
  29: 'CHA CHA / BEGUINE',
  30: 'SAMBA / MAMBO',
  31: 'SL. ROCK / BALLAD',
  32: "ROCKN'R / SHUFFLE",
  33: 'SWING / FOXTROT',
  34: 'WALTZ / JAZZ WALTZ',
};

const rhythmByNumber = (n) => FACTORY_RHYTHMS[n - 1];

/** Panel recipe for reaching a given rhythm by hand. */
function rhythmRecipe(def) {
  const lines = [
    `Panel   : przycisk ${def.button} (${BUTTON_LABELS[def.button]})`,
    `Grupa   : F-RH ${def.rh} - nacisnij ${def.rh === 1 ? 5 : 6}`,
    `SELECTOR: ${def.selector ? 'wlaczony (4) - dolna nazwa na przycisku' : 'wylaczony (4) - gorna nazwa na przycisku'}`,
    `Tempo   : ${def.bpm} BPM (fabryczne, Tempomat 9)`,
    `Metrum  : ${def.beats}/4${def.beats === 3 ? ' (walc)' : ''}`,
  ];
  if (def.rh === 2) lines.push('Uwaga   : F-RH 1 (5) musi byc zgaszony');
  return lines.join('\n');
}

// --------------------------------------------------------------------------- clock

class ClockMaster {
  #port;
  #intervalMs;
  #timer = null;
  #next = 0;
  #running = false;

  constructor(port, bpm, ppqn = PPQN) {
    this.#port = port;
    this.#intervalMs = 60_000 / (bpm * ppqn);
  }

  /** Tempo can change between rhythms, because each factory rhythm has its own. */
  setBpm(bpm) {
    this.#intervalMs = 60_000 / (bpm * PPQN);
  }

  get running() {
    return this.#running;
  }

  start() {
    if (this.#running) return;
    this.#port.sendMessage([0xfa]); // Start
    this.#running = true;
    this.#next = performance.now();
    this.#schedule();
  }

  #schedule = () => {
    if (!this.#running) return;
    this.#port.sendMessage([0xf8]); // Clock
    this.#next += this.#intervalMs;
    const drift = this.#next - performance.now();
    this.#timer = setTimeout(this.#schedule, drift > 0 ? drift : 0);
  };

  stop() {
    if (!this.#running) return;
    this.#running = false;
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#port.sendMessage([0xfc]); // Stop
  }
}

// ----------------------------------------------------------------------- recording

class Recorder {
  #events = [];
  #active = false;
  #startedAt = 0;

  constructor(input) {
    input.on('message', (_deltaTime, message) => {
      if (!this.#active) return;
      const [status = 0, data1 = 0, data2 = 0] = message;
      const type = status & 0xf0;
      const isOn = type === 0x90 && data2 > 0;
      const isOff = type === 0x80 || (type === 0x90 && data2 === 0);
      if (!isOn && !isOff) return;
      this.#events.push({
        t: (performance.now() - this.#startedAt) / 1000,
        ch: status & 0x0f,
        note: data1,
        velocity: isOn ? data2 : 0,
      });
    });
  }

  async record(clock, seconds, name) {
    this.#events = [];
    this.#startedAt = performance.now();
    this.#active = true;
    clock.start();
    await delay(seconds * 1000);
    clock.stop();
    this.#active = false;
    return { name, events: this.#events, durationSec: seconds };
  }
}

/** Pair note-ons with note-offs and convert seconds to output ticks. */
function notePairs(take, bpm) {
  const toTicks = (s) => Math.max(0, Math.round((s * bpm * OUT_PPQN) / 60));
  const open = new Map();
  const pairs = [];

  for (const ev of take.events) {
    const key = `${ev.ch}:${ev.note}`;
    if (ev.velocity > 0) {
      open.set(key, { start: toTicks(ev.t), velocity: ev.velocity, ch: ev.ch, note: ev.note });
      continue;
    }
    const started = open.get(key);
    if (!started) continue; // note-off with note-on before the take started
    open.delete(key);
    pairs.push({ ...started, end: toTicks(ev.t) });
  }

  const limit = toTicks(take.durationSec);
  for (const started of open.values()) {
    pairs.push({ ...started, end: limit });
  }
  return pairs;
}

// ------------------------------------------------------------------- SMF writing

const vlq = (value) => {
  const bytes = [value & 0x7f];
  let rest = Math.floor(value / 128);
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  return bytes;
};

const metaEvent = (type, payload) => [0xff, type, ...vlq(payload.length), ...payload];
const utf8 = (text) => [...Buffer.from(text, 'utf8')];
const u32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

/** Build a format-0 SMF with one sequence of marked sections. */
function buildMidiFile(sections, { bpm, beatsPerBar, gapBars = 1, name = 'rhythm', trim = true }) {
  const ticksPerBar = beatsPerBar * OUT_PPQN;
  const tempo = Math.round(60_000_000 / bpm);
  const events = [
    { tick: 0, order: 0, bytes: metaEvent(0x03, utf8(name)) },
    { tick: 0, order: 0, bytes: metaEvent(0x51, [(tempo >>> 16) & 0xff, (tempo >>> 8) & 0xff, tempo & 0xff]) },
  ];
  let cursor = 0;

  for (const take of sections) {
    events.push({ tick: cursor, order: 0, bytes: metaEvent(0x06, utf8(take.name)) });
    const pairs = notePairs(take, bpm);
    // The CX 5 answers Start with a few ms of latency; drop that lead-in so the
    // pattern begins on beat 1 of the exported file.
    const lead = trim && pairs.length > 0 ? Math.min(...pairs.map((p) => p.start)) : 0;
    for (const p of pairs) {
      const start = p.start - lead;
      events.push({ tick: cursor + start, order: 2, bytes: [0x90 | p.ch, p.note, p.velocity] });
      events.push({
        tick: cursor + Math.max(p.end - lead, start + 1),
        order: 1,
        bytes: [0x80 | p.ch, p.note, 0],
      });
    }
    const takeTicks = Math.round((take.durationSec * bpm * OUT_PPQN) / 60);
    cursor += takeTicks + gapBars * ticksPerBar;
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const track = [];
  let previous = 0;
  for (const event of events) {
    track.push(...vlq(event.tick - previous), ...event.bytes);
    previous = event.tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00); // end of track

  return Buffer.from([
    ...Buffer.from('MThd'),
    ...u32(6),
    0x00,
    0x00, // format 0
    0x00,
    0x01, // one track
    ...u32(OUT_PPQN).slice(2),
    ...Buffer.from('MTrk'),
    ...u32(track.length),
    ...track,
  ]);
}

// ------------------------------------------------------------------ PAT export

/**
 * CX 5 note → General MIDI drum note, used by `.pat` export.
 *
 * The CX 5 sends near-GM notes but splits one sound into variants (three bass drums,
 * two snares, two hi-hats, …). `.pat` has no channel and no velocity, so variants are
 * collapsed onto a single GM note per instrument family and their steps are merged.
 * Notes missing here (Synthedrum, "Hey", "Aha") are written unchanged.
 *
 * Source: CX 5 manual, "MIDI Note Numbers" appendix (notes 36–64).
 */
const GM_DRUM_NOTES = new Map([
  [36, 36], // Bass drum, Rock
  [61, 36], // Bass drum, Soft
  [62, 36], // Bass drum, Disco
  [37, 37], // Rimshot
  [38, 38], // Snare drum, Disco
  [40, 38], // Snare drum, Soft
  [59, 38], // Trill (snare roll)
  [53, 38], // Brush
  [39, 39], // Handclap
  [42, 42], // Hi-hat closed
  [44, 42], // Hi-hat closed (alt note)
  [41, 43], // Tom tom low
  [43, 43], // Tom tom low (alt note)
  [46, 46], // Hi-hat open
  [45, 47], // Tom tom high
  [47, 47], // Tom tom high (alt note)
  [49, 51], // Cymbal ride → GM Ride Cymbal 1
  [51, 49], // Crash cymbal, soft → GM Crash Cymbal 1
  [52, 49], // Crash cymbal
  [55, 54], // Tambourine
  [56, 56], // Cowbell low
  [58, 56], // Cowbell high
  [57, 70], // Maracas
  [48, 61], // Bongo low → GM Low Bongo
  [50, 60], // Bongo high → GM Hi Bongo
  [54, 76], // Woodblock / Claves → GM Hi Wood Block
  [60, 76], // Woodblock
]);

/**
 * Render one section as a drum-patterns `.pat` text grid.
 *
 * Format: `<note> <steps>` per instrument plus an optional `AC` line marking accented
 * steps. Rows go from the highest note down, so the bass drum (36) sits last and `AC`
 * closes the file. Compatible with pat2midi and the drum-patterns corpus. Velocity is
 * lossy by design — only the accent line survives, everything else becomes a plain hit.
 *
 * With `gm` (the default) notes are normalised to General MIDI via `GM_DRUM_NOTES`,
 * so every bass drum variant lands on 36, every snare variant on 38, and so on.
 */
function buildPat(take, { bpm, beatsPerBar, stepsPerBeat = 4, accentVelocity = 100, gm = true }) {
  const ticksPerStep = OUT_PPQN / stepsPerBeat;
  const bars = Math.max(1, Math.round(((take.durationSec * bpm) / 60) / beatsPerBar));
  const steps = bars * beatsPerBar * stepsPerBeat;
  const grid = new Map();
  const stepVelocity = new Uint8Array(steps);

  for (const pair of notePairs(take, bpm)) {
    const note = gm ? (GM_DRUM_NOTES.get(pair.note) ?? pair.note) : pair.note;
    const step = Math.round(pair.start / ticksPerStep);
    if (step < 0 || step >= steps) continue;
    if (!grid.has(note)) grid.set(note, new Uint8Array(steps));
    grid.get(note)[step] = 1;
    stepVelocity[step] = Math.max(stepVelocity[step], pair.velocity);
  }

  const hasAccents = stepVelocity.some((v) => v >= accentVelocity);
  const lines = [...grid.keys()]
    .sort((a, b) => b - a) // highest note first, kick (36) at the bottom
    .map((note) => {
      const row = [...grid.get(note)].map((on) => (on ? 'x' : '-')).join('');
      return `${note} ${row}`;
    });

  if (hasAccents) {
    lines.push(`AC ${[...stepVelocity].map((v) => (v >= accentVelocity ? 'x' : '-')).join('')}`);
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------- prompting

let rl = null;

/** Kept lazy: an open readline interface would keep the process alive after `--list`. */
function promptInterface() {
  if (rl === null) {
    rl = createInterface({ input: process.stdin, output: process.stdout, terminal: INTERACTIVE });
    rl.on('SIGINT', () => process.exit(130));
  }
  return rl;
}

function closePrompt() {
  if (rl !== null) {
    rl.close();
    rl = null;
  }
}

async function ask(prompt) {
  if (!INTERACTIVE) {
    console.log(`${prompt} [pominięto: brak TTY]`);
    return;
  }
  try {
    await promptInterface().question(prompt);
  } catch {
    /* stdin closed */
  }
}

// ------------------------------------------------------------------------- helpers

const parseRange = (spec) =>
  spec
    .split(',')
    .flatMap((chunk) => {
      const part = chunk.trim();
      if (!part) return [];
      const [from, to] = part.split('-').map(Number);
      if (to === undefined) return [from];
      return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    })
    .filter((n) => Number.isInteger(n) && n > 0);

const safeName = (text) => text.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-+|-+$/g, '') || 'rhythm';

function pickPort(names) {
  const candidates = names.filter((name) => !SOFTWARE_PORT.test(name));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function listPorts() {
  const input = new Input();
  const output = new Output();
  const inputs = Array.from({ length: input.getPortCount() }, (_, i) => input.getPortName(i));
  const outputs = Array.from({ length: output.getPortCount() }, (_, i) => output.getPortName(i));
  return { inputs, outputs };
}

function openPorts({ inPort, outPort }) {
  const { inputs, outputs } = listPorts();
  const inName = inPort ?? pickPort(inputs);
  const outName = outPort ?? pickPort(outputs);
  const inIndex = inputs.indexOf(inName);
  const outIndex = outputs.indexOf(outName);
  if (inIndex < 0 || outIndex < 0) return { error: true, inputs, outputs };

  const input = new Input();
  input.ignoreTypes(true, true, true); // only note data matters here
  input.openPort(inIndex);
  const output = new Output();
  output.openPort(outIndex);
  return { input, output, inName, outName };
}

// ------------------------------------------------------------------------- capture

async function recordRhythm(ctx, number) {
  const { output, recorder, clock, options } = ctx;
  const def = rhythmByNumber(number);
  const name = options.name ?? def.name;
  const base = `${String(number).padStart(2, '0')}-${safeName(name)}`;

  // Factory tempo is the default: the CX 5 follows our clock, so sending the stored
  // BPM reproduces the original speed and the same value lands in the .mid header.
  const bpm = options.bpm ?? def.bpm;
  const beats = options.beatsPerBar ?? def.beats;

  console.log(`\n=== Rytm ${number}: ${def.name}` +
    `${options.name ? ` (plik: ${name})` : ''} ===`);
  if (def) console.log(rhythmRecipe(def));

  if (!options.manualSelect) {
    output.sendMessage([0xc0 | options.pcChannel, Math.max(0, number - 1)]);
    await delay(300);
  } else {
    await ask('  Ustaw rytm wg instrukcji powyzej, potem Enter...');
  }

  clock.setBpm(bpm);
  const barSec = 60 / bpm * beats;
  const sections = [];

  for (const section of options.sections) {
    switch (section) {
      case 'intro':
        await ask('  [INTRO] Naciśnij INTRO/BREAK przy ZATRZYMANYM rytmie, potem Enter...');
        sections.push(await recorder.record(clock, barSec * options.barsIntro, 'INTRO'));
        break;
      case 'main':
        sections.push(await recorder.record(clock, barSec * options.bars, 'MAIN'));
        break;
      case 'break':
        await ask('  [BREAK] Enter = start; w 1. takcie stuknij INTRO/BREAK...');
        sections.push(await recorder.record(clock, barSec * options.barsBreak, 'BREAK'));
        break;
      case 'ending':
        await ask('  [ENDING] Enter = start; w 1. takcie naciśnij 2ND FUNCTION...');
        sections.push(await recorder.record(clock, barSec * options.barsEnding, 'ENDING'));
        break;
    }
    await delay(options.gapMs);
  }

  if (sections.length === 0) return;

  await mkdir(options.outDir, { recursive: true });
  const writeOptions = { bpm, beatsPerBar: beats };

  if (options.split) {
    const written = [];
    for (const take of sections) {
      const file = `${base}-${take.name.toLowerCase()}`;
      await writeFile(
        join(options.outDir, `${file}.mid`),
        buildMidiFile([take], { ...writeOptions, gapBars: 0, name: file, trim: options.trim }),
      );
      written.push(`${file}.mid`);
    }
    console.log(`  MIDI ${bpm} BPM: ${written.join(', ')}`);
  } else {
    const path = join(options.outDir, `${base}.mid`);
    await writeFile(path, buildMidiFile(sections, { ...writeOptions, name: base, trim: options.trim }));
    const hits = sections.reduce((sum, take) => sum + take.events.filter((e) => e.velocity > 0).length, 0);
    console.log(`  ${base}.mid (${hits} uderzeń, ${bpm} BPM)`);
  }

  if (options.pat) {
    const patOptions = {
      bpm,
      beatsPerBar: beats,
      stepsPerBeat: options.patSteps,
      accentVelocity: options.patAccent,
      gm: options.patGm,
    };
    const written = [];
    for (const take of sections) {
      const file = `${base}-${take.name.toLowerCase()}`;
      await writeFile(join(options.outDir, `${file}.pat`), buildPat(take, patOptions));
      written.push(`${file}.pat`);
    }
    console.log(`  PAT: ${written.join(', ')}`);
  }
}

async function probe(ctx) {
  const { output, recorder, clock, options } = ctx;
  const number = options.rhythms[0] ?? 1;
  const def = rhythmByNumber(number);
  const bpm = options.bpm ?? def.bpm;
  const beats = options.beatsPerBar ?? def.beats;

  console.log(`\n=== Rytm ${number}: ${def.name} ===`);
  console.log(rhythmRecipe(def));

  if (!options.manualSelect) {
    output.sendMessage([0xc0 | options.pcChannel, Math.max(0, number - 1)]);
    await delay(300);
  } else {
    await ask('  Ustaw rytm wg instrukcji powyzej, potem Enter...');
  }

  clock.setBpm(bpm);
  const barSec = 60 / bpm * beats;
  const take = await recorder.record(clock, barSec * 2, 'PROBE');
  const hits = countHits(take);

  console.log('\nNuta  Uderzenia');
  console.log('----  ---------');
  for (const note of [...hits.keys()].sort((a, b) => a - b)) {
    console.log(`${String(note).padStart(4)}  ${String(hits.get(note)).padStart(9)}`);
  }
  const total = [...hits.values()].reduce((a, b) => a + b, 0);
  console.log(`\nRazem uderzeń: ${total}, różnych nut: ${hits.size}`);
}

function countHits(take) {
  const hits = new Map();
  for (const ev of take.events) {
    if (ev.velocity > 0) hits.set(ev.note, (hits.get(ev.note) ?? 0) + 1);
  }
  return hits;
}

/** Walk Program Change codes 0-63 and report what each one triggers. */
async function pcScan(ctx) {
  const { output, recorder, clock, options } = ctx;
  const bpm = options.bpm ?? 120;
  clock.setBpm(bpm);
  const barSec = 60 / bpm * (options.beatsPerBar ?? 4);
  // Two full pattern cycles, so the signature does not depend on where we joined.
  const scanSec = barSec * 4;
  const rows = [];

  console.log('Skanowanie kodów Program Change 0-63 (4 takty na kod)...');
  for (let code = 0; code < 64; code += 1) {
    output.sendMessage([0xc0 | options.pcChannel, code]);
    await delay(250);
    const take = await recorder.record(clock, scanSec, `PC ${code}`);
    const hits = countHits(take);
    const notes = [...hits.keys()].sort((a, b) => a - b);
    rows.push({
      code,
      total: [...hits.values()].reduce((a, b) => a + b, 0),
      notes: notes.length,
      signature: notes.join(','),
    });
    process.stdout.write(`\r  ${code + 1}/64`);
  }
  process.stdout.write('\n\n');

  const groups = Map.groupBy(rows, (row) => row.signature || '—');
  console.log('kod  uderzeń  nut  podpis');
  console.log('---  -------  ---  ------');
  for (const row of rows) {
    const shared = groups.get(row.signature || '—').length > 1 ? ' (powtórka)' : '';
    console.log(
      `${String(row.code).padStart(3)}  ${String(row.total).padStart(7)}  ${String(row.notes).padStart(3)}  ${row.signature.slice(0, 40)}${shared}`,
    );
  }
  console.log('\nKody z identycznym podpisem = ten sam rytm (lub brak reakcji).');
  console.log('Nazwy rytmów odczytaj z wyświetlacza CX 5 — skrypt ich nie widzi.');
}

// ---------------------------------------------------------------------------- cli

const USAGE = `Nagrywa rytmy z WERSI Drum Composer CX 5 do plików .mid.

Użycie: node capture-rhythms.mjs [opcje]

  --list                wypisz porty MIDI i wyjdź
  --probe               nagraj 2 takty i wypisz mapę nut
  --pc-scan             przeskanuj kody Program Change 0-63
  --in <nazwa>          port wejściowy (CX 5 OUT -> interfejs)
  --out-port <nazwa>    port wyjściowy (interfejs -> CX 5 IN)
  --rhythms <zakres>    zakres rytmów, np. 1-64 lub 1-16,33 (domyślnie 1-64)
  --name <nazwa>        nazwa bazowa pliku (domyślnie rhythmNN)
  --out <katalog>       katalog wyjściowy (domyślnie out)
  --bpm <liczba>        wymuś tempo (domyślnie: fabryczne tempo rytmu)
  --beats-per-bar <n>   wymuś metrum (domyślnie: z tabeli rytmów)
  --bars <n>            takty patternu głównego (domyślnie 4)
  --bars-intro <n>      takty intra (domyślnie 2)
  --bars-break <n>      takty breaku (domyślnie 2)
  --bars-ending <n>     takty zakończenia (domyślnie 3)
  --sections <lista>    intro,main,break,ending
  --no-split            jeden plik na rytm (domyślnie osobny na sekcję)
  --no-trim             nie usuwaj ciszy przed pierwszym uderzeniem
  --manual-select       wybieraj rytmy na panelu zamiast Program Change
  --gap-ms <n>          pauza między sekcjami w ms (domyślnie 400)
  --pc-channel <1-16>   kanał Program Change (domyślnie 15 wg instrukcji)
  --pat                 zapisz też tekstowe pliki .pat (po jednym na sekcję)
  --pat-raw             w .pat zachowaj oryginalne nuty CX 5 (bez mapowania na GM)
  --pat-steps <n>       kroków na uderzenie w .pat (domyślnie 4 => 16 na takt 4/4)
  --pat-accent <vel>    próg velocity dla linii AC w .pat (domyślnie 100)
`;

const CLI_OPTIONS = {
  list: { type: 'boolean', default: false },
  probe: { type: 'boolean', default: false },
  'pc-scan': { type: 'boolean', default: false },
  in: { type: 'string' },
  'out-port': { type: 'string' },
  rhythms: { type: 'string' },
  rhythm: { type: 'string' }, // alias dla --rhythms
  name: { type: 'string' },
  out: { type: 'string', default: 'out' },
  bpm: { type: 'string' },
  'beats-per-bar': { type: 'string' },
  bars: { type: 'string', default: '4' },
  'bars-intro': { type: 'string', default: '2' },
  'bars-break': { type: 'string', default: '2' },
  'bars-ending': { type: 'string', default: '3' },
  sections: { type: 'string', default: 'intro,main,break,ending' },
  'no-split': { type: 'boolean', default: false },
  trim: { type: 'boolean', default: true },
  'no-trim': { type: 'boolean', default: false },
  'manual-select': { type: 'boolean', default: false },
  'gap-ms': { type: 'string', default: '400' },
  'pc-channel': { type: 'string', default: String(PC_CHANNEL) },
  pat: { type: 'boolean', default: false },
  'pat-raw': { type: 'boolean', default: false },
  'pat-steps': { type: 'string', default: '4' },
  'pat-accent': { type: 'string', default: '100' },
  help: { type: 'boolean', short: 'h', default: false },
};

function parseCli(argv) {
  try {
    return parseArgs({ args: argv, options: CLI_OPTIONS, allowPositionals: false, strict: true })
      .values;
  } catch (error) {
    console.error(`${error.message}\n`);
    console.error(USAGE);
    process.exit(2);
  }
}

async function main() {
  const values = parseCli(process.argv.slice(2));
  values.rhythms ??= values.rhythm ?? '1-64';

  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  if (values.list) {
    const { inputs, outputs } = listPorts();
    console.log('Wejścia (CX 5 MIDI OUT -> interfejs):');
    for (const name of inputs) console.log(`  ${name}`);
    console.log('\nWyjścia (interfejs -> CX 5 MIDI IN):');
    for (const name of outputs) console.log(`  ${name}`);
    return 0;
  }

  const sections = values.sections.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const unknown = sections.filter((s) => !SECTIONS.includes(s));
  if (unknown.length > 0) {
    console.error(`Nieznane sekcje: ${unknown.join(', ')}. Dozwolone: ${SECTIONS.join(', ')}`);
    return 2;
  }

  const options = {
    rhythms: parseRange(values.rhythms),
    sections,
    name: values.name,
    outDir: values.out,
    bpm: values.bpm === undefined ? undefined : Number(values.bpm),
    beatsPerBar:
      values['beats-per-bar'] === undefined ? undefined : Number(values['beats-per-bar']),
    bars: Number(values.bars),
    barsIntro: Number(values['bars-intro']),
    barsBreak: Number(values['bars-break']),
    barsEnding: Number(values['bars-ending']),
    split: !values['no-split'],
    manualSelect: values['manual-select'],
    gapMs: Number(values['gap-ms']),
    pcChannel: Number(values['pc-channel']) - 1,
    trim: values.trim && !values['no-trim'],
    pat: values.pat,
    patGm: !values['pat-raw'],
    patSteps: Number(values['pat-steps']),
    patAccent: Number(values['pat-accent']),
  };

  if (options.bpm !== undefined && (!Number.isFinite(options.bpm) || options.bpm <= 0)) {
    console.error('--bpm musi być liczbą > 0');
    return 2;
  }

  const invalid = options.rhythms.filter((n) => rhythmByNumber(n) === undefined);
  if (invalid.length > 0) {
    console.error(`Rytm poza zakresem 1-64: ${invalid.join(', ')}`);
    console.error('Numer = pozycja w tabeli z dodatku do instrukcji (Appendix Rhythm List).');
    return 2;
  }

  const ports = openPorts({ inPort: values.in, outPort: values['out-port'] });
  if (ports.error) {
    console.error('Nie mogę jednoznacznie wybrać portu MIDI. Dostępne:\n');
    console.error(`  wejścia: ${ports.inputs.join(', ') || 'brak'}`);
    console.error(`  wyjścia: ${ports.outputs.join(', ') || 'brak'}`);
    console.error('\nWskaż porty przez --in <nazwa> i --out-port <nazwa>.');
    return 1;
  }

  console.log(`Port wejściowy : ${ports.inName}`);
  console.log(`Port wyjściowy : ${ports.outName}`);

  const ctx = {
    input: ports.input,
    output: ports.output,
    recorder: new Recorder(ports.input),
    clock: new ClockMaster(ports.output, options.bpm ?? 120),
    options,
  };

  try {
    if (values.probe) await probe(ctx);
    else if (values['pc-scan']) await pcScan(ctx);
    else {
      for (const number of options.rhythms) await recordRhythm(ctx, number);
    }
  } finally {
    ctx.clock.stop();
    ctx.input.closePort();
    ctx.output.closePort();
    closePrompt();
  }

  console.log('\nGotowe.');
  return 0;
}

if (import.meta.main) {
  process.on('SIGINT', () => {
    console.log('\nPrzerwano.');
    process.exit(130);
  });

  process.exitCode = await main();
}

export {
  FACTORY_RHYTHMS,
  GM_DRUM_NOTES,
  buildMidiFile,
  buildPat,
  notePairs,
  parseRange,
  rhythmByNumber,
  rhythmRecipe,
  safeName,
};





