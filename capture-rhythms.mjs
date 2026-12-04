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

import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Input, Output } from '@julusian/midi';
import naudiodon from 'naudiodon2';

const PPQN = 24; // CX 5 follows standard 24 pulses per quarter note
const OUT_PPQN = 480; // resolution of the written .mid files
const PC_CHANNEL = 15; // 1-based default, per manual: Program Change on MIDI channel 15
const SOFTWARE_PORT = /microsoft gs wavetable|microsoft midi mapper|midi mapper/i;
const SECTIONS = ['intro', 'main', 'break', 'ending'];
const INTERACTIVE = process.stdin.isTTY === true;
const AUDIO_RATE = 48000; // Hz, capture & WAV
const AUDIO_CHANNELS = 8; // Focusrite exposes its input strip as 8 channels
const AUDIO_DEFAULT_LR = [4, 5]; // zero-based focusrite inputs 5 & 6 (L/R)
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
  #firstNoteResolve = null;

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
      if (isOn && this.#firstNoteResolve) {
        const resolve = this.#firstNoteResolve;
        this.#firstNoteResolve = null;
        resolve();
      }
    });
  }

  /**
   * Record `seconds` of notes from the CX 5.
   *
   * Normal sections run on the clock fed from the first moment: `clock.start()` is sent
   * and the CX 5 starts on the downbeat. An interaction section entered from a *stopped*
   * state (the intro) is different: pressing `INTRO/BREAK` fires the first notes over MIDI
   * *before* any clock is sent, then the machine waits for it. With `startOnFirstNote` the
   * recorder listens first and only starts the clock at that first note, so the downbeat is
   * captured and anchored at t = 0 instead of being lost.
   */
  async record(clock, seconds, name, { startOnFirstNote = false, waitSec = 20 } = {}) {
    this.#events = [];
    this.#startedAt = performance.now();
    this.#active = true;

    const firstNote =
      startOnFirstNote &&
      new Promise((resolve) => {
        this.#firstNoteResolve = resolve;
      });

    try {
      if (startOnFirstNote) {
        console.log('    ...czekam na pierwszą nutę (naciśnij INTRO/BREAK — nagranie ruszy samo)...');
        await Promise.race([firstNote, delay(waitSec * 1000)]);
      }
      clock.start();
      await delay(seconds * 1000);
      clock.stop();
    } finally {
      this.#active = false;
      this.#firstNoteResolve = null;
    }

    let events = this.#events;
    if (startOnFirstNote) {
      // Anchor t = 0 at the first note (the intro downbeat).
      const first = events.find((event) => event.velocity > 0);
      if (first) {
        const shift = first.t;
        events = events
          .map((event) => ({ ...event, t: Math.max(0, event.t - shift) }))
          .filter((event) => event.t >= 0);
      }
    }
    // A take started on its own first note is already aligned to its bar 1, so slicing
    // must not apply the MAIN-based phase shift to it.
    return { name, events, durationSec: seconds, selfAligned: startOnFirstNote };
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

// ----------------------------------------------------------------- Audio recording

const { AudioIO, SampleFormat16Bit } = naudiodon;

/** Pick the Focusrite input device id from the naudiodon device list. */
function findFocusriteInput() {
  const matches = naudiodon
    .getDevices()
    .filter((d) => /focusrite/i.test(d.name) && d.maxInputChannels >= 8);
  return matches[0] ?? null;
}

/**
 * A stereo WAV (PCM 16-bit) written from 8-channel Focusrite captures, keeping only the
 * L/R channels (the drums on Focusrite inputs 5/6).
 */
function writeStereoWav(pcm16le, sampleRate = AUDIO_RATE) {
  const dataSize = pcm16le.length;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // channels (stereo L/R)
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2 * 2, 28); // byte rate
  buf.writeUInt16LE(2 * 2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  pcm16le.copy(buf, 44);
  return buf;
}

class AudioRecorder {
  #chunks = [];
  #stream = null;
  #deviceId;
  #rate;
  #lr;

  constructor({ deviceId, rate = AUDIO_RATE, lr = AUDIO_DEFAULT_LR }) {
    this.#deviceId = deviceId;
    this.#rate = rate;
    this.#lr = lr;
  }

  get deviceId() {
    if (this.#deviceId !== undefined) return this.#deviceId;
    const dev = findFocusriteInput();
    if (!dev) throw new Error('Nie znaleziono wejścia Focusrite (min. 8 kanałów).');
    return dev.id;
  }

  /**
   * Short calibration capture to find the two most energetic input channels, used when
   * `lr` was not specified. The drums are usually on a single Focusrite input that a user
   * may have wired differently from the default 5/6.
   */
  async calibrateLr(ms = 600) {
    const stream = new AudioIO({
      inOptions: {
        channelCount: AUDIO_CHANNELS,
        sampleFormat: SampleFormat16Bit,
        sampleRate: this.#rate,
        deviceId: this.deviceId,
        closeOnError: false,
      },
    });
    const energy = new Array(AUDIO_CHANNELS).fill(0);
    let frames = 0;
    const record = await new Promise((resolve) => {
      stream.on('data', (buf) => {
        const f = buf.length / (AUDIO_CHANNELS * 2);
        frames += f;
        for (let fi = 0; fi < f; fi += 1) {
          for (let c = 0; c < AUDIO_CHANNELS; c += 1) {
            const v = buf.readInt16LE((fi * AUDIO_CHANNELS + c) * 2);
            energy[c] += v * v;
          }
        }
      });
      stream.start();
      setTimeout(() => { stream.quit(); resolve(); }, ms);
    });
    // Mean RMS amplitude per channel over the window; only trust auto-selection when a
    // channel clearly carries a signal (well above the idle input strip's noise floor).
    // If everything is near-silent the drums weren't playing during calibration, so fall
    // back to the documented default wiring (Focusrite 5/6) instead of locking onto the
    // channel with the most idle noise.
    const rms = energy.map((e) => Math.sqrt(e / Math.max(1, frames)));
    const peak = Math.max(...rms);
    if (peak < 100) {
      console.log(`  Auto-wybór kanałów audio: brak wyraźnego sygnału — używam domyślnych (${AUDIO_DEFAULT_LR.map((c) => c + 1).join(', ')})`);
      return [...AUDIO_DEFAULT_LR];
    }
    const ranked = rms.map((e, c) => ({ c, e })).sort((a, b) => b.e - a.e);
    const top = ranked.slice(0, 2).map((r) => r.c);
    console.log(`  Auto-wybór kanałów audio: ${top.map((c) => c + 1).join(', ')} (najgłośniejsze wejścia)`);
    return top;
  }

  /** Start capturing from the Focusrite's 8-channel input. */
  async start() {
    let lr = this.#lr;
    if (!lr) {
      lr = await this.calibrateLr();
      this.#lr = lr;
    }
    this.#chunks = [];
    this.#stream = new AudioIO({
      inOptions: {
        channelCount: AUDIO_CHANNELS,
        sampleFormat: SampleFormat16Bit,
        sampleRate: this.#rate,
        deviceId: this.deviceId,
        closeOnError: false,
      },
    });
    this.#stream.on('data', (buf) => this.#chunks.push(buf));
    this.#stream.start();
  }

  /** Collect the L/R channels from the captured interleaved 8-channel audio. */
  stop() {
    if (this.#stream) {
      this.#stream.quit();
      this.#stream = null;
    }
    if (this.#chunks.length === 0) return Buffer.alloc(0);

    const lr = this.#lr ?? AUDIO_DEFAULT_LR;
    // Fraction of the max level that counts as "silence" (below this the leading/gap
    // samples and the idle channel are treated as noise).
    const SILENCE = 300; // amplitude threshold
    // Build the stereo L/R sample streams.
    const frames = this.#chunks.reduce((n, c) => n + c.length / (AUDIO_CHANNELS * 2), 0);
    const L = new Int16Array(frames);
    const R = new Int16Array(frames);
    let idx = 0;
    for (const chunk of this.#chunks) {
      const cframes = chunk.length / (AUDIO_CHANNELS * 2);
      for (let f = 0; f < cframes; f += 1) {
        const base = f * AUDIO_CHANNELS * 2;
        L[idx] = chunk.readInt16LE(base + lr[0] * 2);
        R[idx] = chunk.readInt16LE(base + lr[1] * 2);
        idx += 1;
      }
    }
    if (frames === 0) return Buffer.alloc(0);

    // Detect the first frame with any real signal (either channel), to drop the leading
    // pre-roll / waiting silence so the loop starts right away.
    let start = 0;
    while (start < frames && Math.abs(L[start]) < SILENCE && Math.abs(R[start]) < SILENCE) start += 1;

    // If one channel is effectively silent (mono feed) and the other carries the signal,
    // mirror the loud channel to both so the drums are not stuck on one side.
    let peakL = 0, peakR = 0;
    for (let i = start; i < frames; i++) {
      peakL = Math.max(peakL, Math.abs(L[i]));
      peakR = Math.max(peakR, Math.abs(R[i]));
    }
    const mono =
      (peakL < SILENCE && peakR >= SILENCE) || (peakR < SILENCE && peakL >= SILENCE);
    const monoLeft = peakL < peakR; // true if R carries the signal
    const out = Buffer.alloc((frames - start) * 4); // 2 ch * 2 bytes
    let o = 0;
    for (let i = start; i < frames; i++) {
      let l = L[i], r = R[i];
      if (mono) { const loud = monoLeft ? R[i] : L[i]; l = loud; r = loud; }
      out.writeInt16LE(l, o); out.writeInt16LE(r, o + 2); o += 4;
    }
    if (start > 0) {
      console.log(`  Audio: przycięto ${(start / this.#rate).toFixed(2)} s ciszy z początku`);
    }
    if (mono) {
      console.log(`  Audio: sygnał tylko na jednym kanale — skopiowano na oba (mono)`);
    }
    return out;
  }

  get rate() {
    return this.#rate;
  }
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

/**
 * Offset to subtract from a take so the section keeps its bar phase.
 *
 * The CX 5 answers Start after a few milliseconds. Removing only that sub-step offset —
 * instead of the distance to the first hit — keeps a section that opens with a rest on
 * the grid, so the exported file loops from bar 1 rather than from its first note.
 */
function startLatency(pairs, stepsPerBeat = MATCH_STEPS_PER_BEAT) {
  if (pairs.length === 0) return 0;
  const stepTicks = OUT_PPQN / stepsPerBeat;
  const first = Math.min(...pairs.map((pair) => pair.start));
  const offset = first % stepTicks;
  return offset <= stepTicks / 4 ? offset : 0;
}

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
    // Drop the CX 5 start latency so the pattern begins on beat 1 of the exported file.
    const lead = trim ? startLatency(pairs) : 0;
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

/**
 * Build a normalized format-0 SMF: instruments translated to the GM map, both note start
 * and end quantized to a 16th-note grid, and original velocity preserved.
 *
 * This mirrors the raw recording but makes it play back exactly on the grid with standard
 * GM drum sounds, so it can be dropped straight into a drum rack without human quantising.
 */
function buildNormalizedMidi(sections, { bpm, beatsPerBar, gapBars = 1, name = 'rhythm' }) {
  const ticksPerBar = beatsPerBar * OUT_PPQN;
  const stepTicks = OUT_PPQN / 4; // 16th note
  const tempo = Math.round(60_000_000 / bpm);
  const events = [
    { tick: 0, order: 0, bytes: metaEvent(0x03, utf8(name)) },
    { tick: 0, order: 0, bytes: metaEvent(0x51, [(tempo >>> 16) & 0xff, (tempo >>> 8) & 0xff, tempo & 0xff]) },
  ];
  let cursor = 0;

  for (const take of sections) {
    events.push({ tick: cursor, order: 0, bytes: metaEvent(0x06, utf8(`${take.name} GM`)) });
    // Quantise, translate to GM and merge exact (note, start) duplicates.
    const grid = new Map(); // key `${note}:${start}` -> {note,start,end,velocity}
    for (const p of notePairs(take, bpm)) {
      const note = GM_DRUM_NOTES.get(p.note) ?? p.note;
      const start = Math.round(p.start / stepTicks) * stepTicks;
      let end = Math.round(p.end / stepTicks) * stepTicks;
      // A note must last at least one 16th and stay on the grid.
      if (end <= start) end = start + stepTicks;
      const key = `${note}:${start}`;
      const existing = grid.get(key);
      if (!existing) {
        grid.set(key, { note, start, end, velocity: p.velocity, ch: p.ch });
      } else {
        existing.end = Math.max(existing.end, end);
        existing.velocity = Math.max(existing.velocity, p.velocity);
      }
    }
    for (const g of grid.values()) {
      events.push({ tick: cursor + g.start, order: 2, bytes: [0x90 | g.ch, g.note, g.velocity] });
      events.push({ tick: cursor + g.end, order: 1, bytes: [0x80 | g.ch, g.note, 0] });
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
 *
 * Instrument names follow the corrected CX 5 manual appendix (Bongo→Conga, Crash Cymbal
 * Soft→Synthe Low, …). Sounds with no clean GM counterpart (Synthe Low→tom, Trill→whistle,
 * Brush→custom) are mapped to the closest GM hit; the truly unmatched ones (Synthedrum,
 * "Hey", "Aha") are written unchanged.
 *
 * Source: CX 5 manual, "Appendix Instrument List".
 */
const GM_DRUM_NOTES = new Map([
  [36, 36], // Bass drum, Rock
  [61, 36], // Bass drum, Soft
  [62, 36], // Bass drum, Disco
  [37, 37], // Rimshot → Side Stick
  [38, 38], // Snare drum, Disco → Acoustic Snare
  [40, 38], // Snare drum, Soft → Acoustic Snare
  [39, 39], // Handclap
  [42, 42], // Hi-hat closed
  [44, 42], // Hi-hat closed (alt note)
  [46, 46], // Hi-hat open
  [41, 41], // Tom tom low → Low Floor Tom
  [43, 41], // Tom tom low (alt note 43)
  [45, 47], // Tom tom high → Low-Mid Tom
  [47, 47], // Tom tom high (alt note 47)
  [48, 64], // Conga low → Low Conga
  [50, 63], // Conga high → Open Hi Conga
  [49, 51], // Cymbal ride → Ride Cymbal 1
  [52, 49], // Crash cymbal → Crash Cymbal 1
  [51, 41], // Synthe Low → Low Floor Tom (analog low-tom tone)
  [53, 93], // Brush → custom GM-93 marker (outside standard set)
  [59, 71], // Trill → Short Whistle (sounds like a whistle)
  [55, 54], // Tambourine
  [56, 56], // Cowbell low
  [58, 56], // Cowbell high
  [57, 70], // Maracas
  [54, 76], // Claves / Woodblock → Hi Wood Block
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

// ---------------------------------------------------------------- section slicing

/**
 * Grid used to compare bars. Independent of `--pat-steps`: matching is always done on
 * sixteenths, because that is where the CX 5 puts its hits.
 */
const MATCH_STEPS_PER_BEAT = 4;

const stepSeconds = (bpm) => 60 / bpm / MATCH_STEPS_PER_BEAT;

/** Onsets of a take quantised to the sixteenth grid, as `{ note, step }`. */
function stepOnsets(take, bpm) {
  const stepTicks = OUT_PPQN / MATCH_STEPS_PER_BEAT;
  return notePairs(take, bpm).map((pair) => ({
    note: pair.note,
    step: Math.round(pair.start / stepTicks),
  }));
}

const takeSteps = (take, bpm) => Math.max(1, Math.round(take.durationSec / stepSeconds(bpm)));

/** Onsets of `steps` from `phase`, bucketed per bar as `${note}:${step}` keys. */
function barOnsets(onsets, steps, phase, stepsPerBar) {
  const bars = [];
  for (let start = phase; start < steps; start += stepsPerBar) {
    const bar = new Set();
    for (const { note, step } of onsets) {
      if (step >= start && step < start + stepsPerBar) bar.add(`${note}:${step - start}`);
    }
    // The last bar is short when the recording stops before a whole bar was captured.
    bars.push({ onsets: bar, length: Math.min(stepsPerBar, steps - start) });
  }
  return bars;
}

/**
 * Similarity between a recorded bar and a main-pattern bar (Jaccard-like).
 *
 * An onset scores 1 when it sits on the same note and step as the reference and 0.5 when
 * it is one step away, which absorbs the occasional quantisation jitter between takes.
 * `limit` trims the reference to the part of the bar that was actually recorded.
 */
function barSimilarity(bar, reference, stepsPerBar, limit = stepsPerBar) {
  let common = 0;
  let expected = 0;
  for (const key of reference) {
    const [note, step] = key.split(':').map(Number);
    if (step >= limit) continue;
    expected += 1;
    if (bar.has(key)) common += 1;
    else if (bar.has(`${note}:${(step - 1 + stepsPerBar) % stepsPerBar}`)) common += 0.5;
    else if (bar.has(`${note}:${(step + 1) % stepsPerBar}`)) common += 0.5;
  }
  return common / (expected + bar.size - common || 1);
}

const MAIN_BAR_SIMILARITY = 0.85;

/** Best similarity of `bar` to any bar of the main pattern. */
function bestBarMatch(bar, length, mainBars, stepsPerBar) {
  let best = 0;
  for (const reference of mainBars) {
    best = Math.max(best, barSimilarity(bar, reference, stepsPerBar, length));
  }
  return best;
}

/**
 * Where the CX 5's bar line sits inside a take.
 *
 * The CX 5 resumes playback from wherever it was stopped, so a take can start at any step
 * of a bar — `main` and the fills do not share a phase. The offset whose bars reproduce the
 * main pattern best is the bar line: a take that is one step off matches no main bar
 * cleanly, while the right offset matches at least one whole bar. Ties go to the smaller
 * sum of matches, then to the offset nearest to MAIN's own grid.
 *
 * When no offset finds a convincing main bar (a fill recorded without any main before it),
 * the take is left on its own grid.
 */
function detectPhase(onsets, steps, mainBars, stepsPerBar) {
  let best = { phase: 0, max: 0, sum: -1 };
  for (let phase = 0; phase < stepsPerBar; phase += 1) {
    if (steps - phase < stepsPerBar) continue;
    let sum = 0;
    let max = 0;
    for (const { onsets: bar, length } of barOnsets(onsets, steps, phase, stepsPerBar)) {
      // A bar cut to a few steps says nothing about the phase.
      if (bar.size === 0 || length < stepsPerBar / 2) continue;
      const match = bestBarMatch(bar, length, mainBars, stepsPerBar);
      sum += match;
      max = Math.max(max, match);
    }
    const better =
      max > best.max + 1e-9 ||
      (Math.abs(max - best.max) <= 1e-9 && sum > best.sum + 1e-9) ||
      (Math.abs(max - best.max) <= 1e-9 &&
        Math.abs(sum - best.sum) <= 1e-9 &&
        phase < best.phase);
    if (better) best = { phase, max, sum };
  }
  return best.max >= MAIN_BAR_SIMILARITY ? best.phase : 0;
}

/** True when every onset of `bar` exists in `container` (±1 step). */
function containsBar(container, bar, stepsPerBar) {
  for (const key of bar) {
    const [note, step] = key.split(':').map(Number);
    const hit = [-1, 0, 1].some((offset) =>
      container.has(`${note}:${(step + offset + stepsPerBar) % stepsPerBar}`),
    );
    if (!hit) return false;
  }
  return true;
}

/**
 * Label every bar of a take.
 *
 * - `main`  — reproduces one of the main-pattern bars. The CX 5 keeps playing main until
 *             the fill starts and drops back into it once the fill ends, so intro tails,
 *             break heads and ending tails are all main bars.
 * - `empty` — no onsets at all (silence after the auto-stop).
 * - `own`   — the section's actual content.
 *
 * A bar where the CX 5 switches back to main holds only the first few hits of main, so a
 * near-empty bar whose onsets are all inside a main bar also counts as `main`.
 */
function classifyBars(bars, mainBars, stepsPerBar) {
  const mainSize = mainBars.reduce((max, bar) => Math.max(max, bar.size), 0);

  return bars.map(({ onsets: bar, length }) => {
    if (bar.size === 0) return 'empty';
    if (bestBarMatch(bar, length, mainBars, stepsPerBar) >= MAIN_BAR_SIMILARITY) return 'main';
    const restart =
      mainSize > 0 &&
      bar.size <= mainSize * 0.25 &&
      mainBars.some((reference) => containsBar(reference, bar, stepsPerBar));
    return restart ? 'main' : 'own';
  });
}

const SLICE_RULES = {
  intro: { leading: false, trailing: true },
  main: { leading: false, trailing: false },
  break: { leading: true, trailing: true },
  ending: { leading: true, trailing: true },
};

function barWord(count) {
  if (count === 1) return '1 takt';
  const last = count % 10;
  const lastTwo = count % 100;
  const few = last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14);
  return `${count} ${few ? 'takty' : 'taktów'}`;
}

function describeBars(kinds) {
  const labels = { main: 'MAIN', empty: 'cisza' };
  const counts = new Map();
  for (const kind of kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts].map(([kind, count]) => `${count} × ${labels[kind] ?? kind}`).join(' + ');
}

/**
 * Shortest repeating unit of a run of bars, in bars (0 = no repetition found).
 *
 * A pattern repeats every bar or two, so bar `k` should equal bar `k - period`. The CX 5
 * often plays a one-shot *startup* bar when it begins (a roll / pickup) that is not part
 * of the loop, so detection first skips any leading bars that never repeat, then finds the
 * smallest period that holds over the remaining steady run. The unit is always a whole bar,
 * so a pattern is never cut below one bar, and the loop must repeat at least twice to be
 * trusted.
 *
 * The winning period is the one with the highest agreement across all its repeats, not the
 * first that merely clears the similarity bar: a 2-bar groove (bar A, B, A, B) where each
 * bar carries a similarly dense hi-hat must resolve to period 2, not 1 — a period-1 read
 * would collapse two distinct bars into one and drop their accents.
 */
function detectLoopPeriod(bars, stepsPerBar) {
  // Drop any leading transient bars, then find the period with the best agreement.
  for (let start = 0; start < bars.length; start += 1) {
    const run = bars.slice(start).filter((bar) => bar.length === stepsPerBar);
    if (run.length < 2) break;
    let best = null;
    for (let period = 1; period <= Math.floor(run.length / 2); period += 1) {
      let min = Infinity;
      let sum = 0;
      let n = 0;
      for (let index = period; index < run.length; index += 1) {
        const s = barSimilarity(run[index].onsets, run[index - period].onsets, stepsPerBar);
        min = Math.min(min, s);
        sum += s;
        n += 1;
      }
      const avg = sum / n;
      if (avg < MAIN_BAR_SIMILARITY || min < MAIN_BAR_SIMILARITY - 0.1) continue;
      // Prefer the most fundamental period: highest average agreement; on an exact tie
      // fall back to the smallest period (a 1-bar loop is the natural read when two bars
      // are truly identical). A longer period only wins when it is measurably better.
      if (!best || avg > best.avg + 1e-9 || (Math.abs(avg - best.avg) <= 1e-9 && period < best.period)) {
        best = { period, start, avg };
      }
    }
    if (best) return { period: best.period, start };
  }
  return 0;
}

/**
 * Derive the number of quarters per bar from a recorded pattern.
 *
 * The CX 5 lets you configure 3/4, 4/4, 5/4 and 6/8, and in this script's model 3/4 and
 * 6/8 collapse to the same 3 quarters per bar, so the candidate set is beats in {3, 4, 5}.
 * For each candidate the pattern is cut on a fixed grid of `beats` quarters and scored by
 * how strongly its bars repeat at their own period: the right meter makes the pattern
 * decompose into repeating whole bars, a wrong one into shifting slices that never match.
 * Returns the best beats, or 0 when no meter is convincing.
 */
function detectBeatsPerBar(onsets, totalSteps, candidates = [3, 4, 5]) {
  let bestBeats = 0;
  let bestScore = -1;
  for (const beats of candidates) {
    const stepsPerBar = beats * MATCH_STEPS_PER_BEAT;
    const bars = barOnsets(onsets, totalSteps, 0, stepsPerBar).filter(
      (bar) => bar.length === stepsPerBar,
    );
    if (bars.length < 2) continue;
    // Score the *period-1* self-similarity: how well each bar reproduces its neighbour at
    // the exact bar length. A correct meter makes consecutive bars near-identical (the CX
    // loops a one-bar unit); a wrong meter slices the pattern into shifting windows that
    // do not align, so this drops sharply.
    let match = 0;
    for (let i = 1; i < bars.length; i += 1) {
      match += barSimilarity(bars[i].onsets, bars[i - 1].onsets, stepsPerBar);
    }
    const score = match / (bars.length - 1);
    // Prefer the meter with the strongest bar-to-bar repeat; tie -> smaller beats.
    if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && beats < bestBeats)) {
      bestBeats = beats;
      bestScore = score;
    }
  }
  return bestScore >= 0.8 ? bestBeats : 0;
}

/** Cut `take` to `[start, end)` seconds, preserving the phase of the kept part. */
function cutTake(take, start, end, margin = 0) {
  return {
    ...take,
    durationSec: end - start,
    events: take.events
      .filter((event) => event.t >= start - margin && event.t < end)
      .map((event) => ({ ...event, t: event.t - start })),
  };
}

/**
 * Keep only each section's own content.
 *
 * The fixed recording windows are deliberately generous, so every take carries extra
 * material: the intro ends with the first bar of main, the break starts with main before
 * the fill, and the ending is main + fill + silence. Cutting those bars off makes each
 * file a clean loop of its own section.
 *
 * Every take is first aligned to the CX 5's bar grid via MAIN, because the machine resumes
 * playback where it was stopped: a fill recorded after a stop can start on any step of a
 * bar, up to a whole beat away from MAIN's grid.
 *
 * MAIN doubles as the reference pattern and is itself shortened to its shortest repeating
 * unit (never less than one bar); without it only silent bars can be detected.
 */
function sliceSections(sections, options) {
  const { bpm, beatsPerBar } = options;
  const stepsPerBar = beatsPerBar * MATCH_STEPS_PER_BEAT;
  const stepSec = stepSeconds(bpm);
  const mainTake = sections.find((take) => take.name === 'MAIN');
  const mainBars = mainTake
    ? barOnsets(stepOnsets(mainTake, bpm), takeSteps(mainTake, bpm), 0, stepsPerBar).map(
        (bar) => bar.onsets,
      )
    : [];
  if (mainBars.length === 0 && sections.some((take) => take.name !== 'MAIN')) {
    console.warn('  (brak nagrania MAIN — nie rozpoznam fragmentów patternu głównego)');
  }

  return sections.map((take) => {
    const onsets = stepOnsets(take, bpm);
    const steps = takeSteps(take, bpm);
    const bars = barOnsets(onsets, steps, 0, stepsPerBar);

    if (take.name === 'MAIN') {
      const loop = detectLoopPeriod(bars, stepsPerBar);
      if (!loop) return take;
      const { period, start } = loop;
      if (period >= bars.length - start) return take;
      const from = start * stepsPerBar * stepSec;
      const note = start > 0 ? `, z początku: ${barWord(start)} takt` : '';
      console.log(
        `  MAIN: ${barWord(bars.length)} -> ${barWord(period)} (najkrótsza pętla${note})`,
      );
      return cutTake(take, from, (start + period) * stepsPerBar * stepSec, stepSec / 4);
    }

    const rule = SLICE_RULES[take.name.toLowerCase()] ?? { leading: false, trailing: false };
    if (!rule.leading && !rule.trailing) return take;

    // A self-aligned take (the intro, started on its own first note) is already on its own
    // bar 1 — apply no MAIN-based phase shift to it.
    const phase =
      take.selfAligned || mainBars.length === 0 ? 0 : detectPhase(onsets, steps, mainBars, stepsPerBar);
    const phased = barOnsets(onsets, steps, phase, stepsPerBar);
    const kinds = classifyBars(phased, mainBars, stepsPerBar);
    const removable = (kind) => kind === 'empty' || (mainBars.length > 0 && kind === 'main');
    let from = 0;
    let to = kinds.length;
    if (rule.leading) while (from < to && removable(kinds[from])) from += 1;
    if (rule.trailing) while (to > from && removable(kinds[to - 1])) to -= 1;
    if (to <= from) {
      console.warn(`  ${take.name}: nie znaleziono własnej treści — zostawiam bez zmian`);
      return take;
    }

    // A section recorded over several loops collapses to a single one.
    const run = phased.slice(from, to);
    const loop = detectLoopPeriod(run, stepsPerBar);
    const loopStart = loop ? loop.start : 0;
    const period = loop ? loop.period : run.length;
    const kept = period >= run.length - loopStart ? run.length : period;
    if (phase === 0 && from === 0 && kept === kinds.length) return take;

    const changes = [];
    if (phase > 0) changes.push(`faza +${phase} kroków`);
    if (from > 0) changes.push(`z początku: ${describeBars(kinds.slice(0, from))}`);
    if (to < kinds.length) changes.push(`z końca: ${describeBars(kinds.slice(to))}`);
    if (kept < run.length) changes.push(`najkrótsza pętla z ${barWord(run.length)}`);
    console.log(`  ${take.name}: ${barWord(kinds.length)} -> ${barWord(kept)} (${changes.join(', ')})`);
    if (phase + to * stepsPerBar > steps) {
      console.warn(
        `  ${take.name}: ostatni takt urwany (nagraj więcej: --bars-${take.name.toLowerCase()} +1)`,
      );
    }

    const start = (phase + (from + loopStart) * stepsPerBar) * stepSec;
    const end = Math.min(start + kept * stepsPerBar * stepSec, take.durationSec);
    // Quarter-step slack so a hit sitting on the cut still lands on step 0, not before it.
    return cutTake(take, start, end, stepSec / 4);
  });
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

async function ask(prompt, keys = null) {
  if (!INTERACTIVE) {
    console.log(`${prompt} [pominięto: brak TTY]`);
    return;
  }
  const rl = promptInterface();
  const input = rl.input;
  return new Promise((resolve) => {
    rl.output.write(prompt);
    const onKeypress = (str, key) => {
      const name = key && key.name;
      // Acknowledge-only prompt: any key (incl. Enter) continues.
      if (keys === null) {
        cleanup();
        resolve('');
        return;
      }
      if (name === 'return' || name === 'enter') {
        cleanup();
        resolve('');
        return;
      }
      const ch = (str || '').toLowerCase();
      if (keys.includes(ch)) {
        cleanup();
        resolve(ch);
        return;
      }
      // Any other key: ignore and keep waiting.
    };
    const cleanup = () => {
      input.removeListener('keypress', onKeypress);
      try {
        input.setRawMode(false);
      } catch {
        /* not a tty */
      }
    };
    try {
      input.setRawMode(true);
      input.resume();
    } catch {
      /* not a tty */
    }
    input.on('keypress', onKeypress);
  });
}

// ------------------------------------------------------------------------- helpers

/** True if any of the output files for a rhythm already exist (used by --skip-existing). */
const fileExists = async (path) => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

const rhythmCaptured = async (dir, base, split) => {
  const candidates = split
    ? SECTIONS.map((s) => `${base}-${s}.mid`)
    : [`${base}.mid`];
  for (const f of candidates) {
    if (await fileExists(join(dir, f))) return true;
  }
  return false;
};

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

  if (options.skipExisting && (await rhythmCaptured(options.outDir, base, options.split))) {
    console.log(`  Rytm ${number} (${def.name}) już zapisany — pomijam (--skip-existing).`);
    return;
  }

  // Factory tempo is the default: the CX 5 follows our clock, so sending the stored
  // BPM reproduces the original speed and the same value lands in the .mid header.
  const bpm = options.bpm ?? def.bpm;
  let beats = options.beatsPerBar ?? def.beats;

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
  const audioRec = options.audio
    ? new AudioRecorder({
        deviceId: options.audioDeviceId,
        rate: options.audioRate,
        lr: options.audioLr,
      })
    : null;

  // Each section is wrapped so the user can retry it (R) if they tapped something wrong.
  for (const section of options.sections) {
    const label = section.toUpperCase();
    while (true) {
      // Audio catches the MIDI clock run plus a following spill bar per section, and the
      // ending adds one extra bar of silence so a fading tail is fully captured.
      const tailBars = section === 'ending' ? 2 : 1;
      let take = null;
      if (audioRec) await audioRec.start();
      try {
        switch (section) {
          case 'intro':
            console.log(`  [${label}] Naciśnij INTRO/BREAK przy ZATRZYMANYM rytmie — nagranie ruszy po pierwszej nucie.`);
            take = await recorder.record(clock, barSec * options.barsIntro, label, {
              startOnFirstNote: true,
            });
            break;
          case 'main':
            console.log(`  [${label}] Nagrywam ${barWord(options.bars + tailBars)}...`);
            take = await recorder.record(clock, barSec * (options.bars + tailBars), label);
            break;
          case 'break':
            await ask(`  [${label}] Enter = start; w 1. takcie stuknij INTRO/BREAK...`);
            take = await recorder.record(clock, barSec * (options.barsBreak + tailBars), label);
            break;
          case 'ending':
            await ask(`  [${label}] Enter = start; w 1. takcie naciśnij 2ND FUNCTION...`);
            take = await recorder.record(clock, barSec * (options.barsEnding + tailBars), label);
            break;
        }
      } finally {
        if (audioRec) take.audio = audioRec.stop();
      }
      sections.push(take);
      // The just-recorded take is the last element.
      const reply = options.retry
        ? await ask(
            `  [${label}] Nagrano (${sections[sections.length - 1].events.length || 0} zdarzeń). Enter = OK, R = powtórz, S = zakończ mijając ten fragment? `,
            ['r', 's'],
          )
        : '';
      if (/^s/i.test(reply)) {
        sections.pop();
        console.log(`  Pomijam ${label}.`);
        break;
      }
      if (/^r/i.test(reply)) {
        sections.pop();
        console.log(`  R — powtarzam ${label}.`);
        continue;
      }
      break;
    }
    await delay(options.gapMs);
  }

  if (sections.length === 0) return;

  // Detect the meter from the recorded pattern and override the table's guess, unless the
  // user forced a meter with --beats-per-bar (options.beatsPerBar is the only path to that,
  // because the table value arrives via the def fallback below).
  if (options.beatsPerBar === undefined && options.slice) {
    const mainTake = sections.find((take) => take.name === 'MAIN') ?? sections[0];
    if (mainTake) {
      const detected = detectBeatsPerBar(
        stepOnsets(mainTake, bpm),
        takeSteps(mainTake, bpm),
      );
      if (detected > 0 && detected !== beats) {
        console.log(
          `  Metrum: ${beats}/4 -> ${detected}/4 (wykryte z długości loopu; nadpisz przez --beats-per-bar)`,
        );
        beats = detected;
      }
    }
  }

  const sliced = options.slice ? sliceSections(sections, { bpm, beatsPerBar: beats }) : sections;

  await mkdir(options.outDir, { recursive: true });
  const writeOptions = { bpm, beatsPerBar: beats };

  if (options.split) {
    const written = [];
    for (const take of sliced) {
      const file = `${base}-${take.name.toLowerCase()}`;
      await writeFile(
        join(options.outDir, `${file}.mid`),
        buildMidiFile([take], { ...writeOptions, gapBars: 0, name: file, trim: options.trim }),
      );
      written.push(`${file}.mid`);
      if (options.norm) {
        const normFile = `${file}.norm`;
        await writeFile(
          join(options.outDir, `${normFile}.mid`),
          buildNormalizedMidi([take], { ...writeOptions, gapBars: 0, name: normFile }),
        );
        written.push(`${normFile}.mid`);
      }
    }
    console.log(`  MIDI ${bpm} BPM: ${written.join(', ')}`);
  } else {
    const path = join(options.outDir, `${base}.mid`);
    const midi = buildMidiFile(sliced, { ...writeOptions, name: base, trim: options.trim });
    await writeFile(path, midi);
    const hits = sliced.reduce(
      (sum, take) => sum + take.events.filter((e) => e.velocity > 0).length,
      0,
    );
    console.log(`  ${base}.mid (${hits} uderzeń, ${bpm} BPM)`);
    if (options.norm) {
      const normPath = join(options.outDir, `${base}.norm.mid`);
      await writeFile(
        normPath,
        buildNormalizedMidi(sliced, { ...writeOptions, name: `${base}.norm` }),
      );
      console.log(`  ${base}.norm.mid (znormalizowany GM/16)`);
    }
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
    for (const take of sliced) {
      const file = `${base}-${take.name.toLowerCase()}`;
      await writeFile(join(options.outDir, `${file}.pat`), buildPat(take, patOptions));
      written.push(`${file}.pat`);
    }
    console.log(`  PAT: ${written.join(', ')}`);
  }

  if (options.audio) {
    const written = [];
    for (const take of sliced) {
      if (!take.audio || take.audio.length === 0) continue;
      const file = `${base}-${take.name.toLowerCase()}`;
      await writeFile(
        join(options.outDir, `${file}.wav`),
        writeStereoWav(take.audio, audioRec ? audioRec.rate : options.audioRate),
      );
      written.push(`${file}.wav`);
    }
    console.log(`  WAV: ${written.join(', ')}`);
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
  --list-audio          wypisz urządzenia audio (wejścia) i wyjdź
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
  --bars-intro <n>      takty intra (domyślnie 3)
  --bars-break <n>      takty breaku (domyślnie 3)
  --bars-ending <n>     takty zakończenia (domyślnie 4)
  --sections <lista>    intro,main,break,ending
  --no-split            jeden plik na rytm (domyślnie osobny na sekcję)
  --no-norm             nie zapisuj znormalizowanego MIDI (GM + siatka 16) obok raw
  --no-trim             nie usuwaj latencji startu CX 5
  --no-slice            nie wycinaj obcych taktów ani nie skracaj do najkrótszej pętli
  --no-retry            nie pytaj po każdej sekcji o akceptację (R = powtórz, S = pomiń)
  --skip-existing       pomiń rytmy, których główny plik już istnieje w --out
  --manual-select       wybieraj rytmy na panelu zamiast Program Change
  --gap-ms <n>          pauza między sekcjami w ms (domyślnie 400)
  --pc-channel <1-16>   kanał Program Change (domyślnie 15 wg instrukcji)
  --pat                 zapisz też tekstowe pliki .pat (po jednym na sekcję)
  --pat-raw             w .pat zachowaj oryginalne nuty CX 5 (bez mapowania na GM)
  --pat-steps <n>       kroków na uderzenie w .pat (domyślnie 4 => 16 na takt 4/4)
  --pat-accent <vel>    próg velocity dla linii AC w .pat (domyślnie 100)
  --audio               nagrywaj też stereo WAV (48 kHz) z kanałów 5/6 Focusrite (MME)
  --audio-device <id>   wymuś wejście audio (domyślnie: automatyczne wykrycie Focusrite)
  --audio-rate <hz>     częstotliwość próbkowania (domyślnie 48000)
  --audio-lr <5,6>      kanały L/R na wejściu (1-based, domyślnie 5,6)
`;

const CLI_OPTIONS = {
  list: { type: 'boolean', default: false },
  'list-audio': { type: 'boolean', default: false },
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
  'bars-intro': { type: 'string', default: '3' },
  'bars-break': { type: 'string', default: '3' },
  'bars-ending': { type: 'string', default: '4' },
  sections: { type: 'string', default: 'intro,main,break,ending' },
  'no-split': { type: 'boolean', default: false },
  norm: { type: 'boolean', default: true },
  'no-norm': { type: 'boolean', default: false },
  trim: { type: 'boolean', default: true },
  'no-trim': { type: 'boolean', default: false },
  slice: { type: 'boolean', default: true },
  'no-slice': { type: 'boolean', default: false },
  retry: { type: 'boolean', default: true },
  'no-retry': { type: 'boolean', default: false },
  'skip-existing': { type: 'boolean', default: false },
  'manual-select': { type: 'boolean', default: false },
  'gap-ms': { type: 'string', default: '400' },
  'pc-channel': { type: 'string', default: String(PC_CHANNEL) },
  pat: { type: 'boolean', default: false },
  'pat-raw': { type: 'boolean', default: false },
  'pat-steps': { type: 'string', default: '4' },
  'pat-accent': { type: 'string', default: '100' },
  audio: { type: 'boolean', default: false },
  'audio-device': { type: 'string' },
  'audio-rate': { type: 'string', default: String(AUDIO_RATE) },
  'audio-lr': { type: 'string' },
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

  if (values['list-audio']) {
    console.log('Urządzenia audio (wejścia ≥ 2 kanałów):');
    for (const d of naudiodon.getDevices()) {
      if (d.maxInputChannels >= 2) {
        console.log(`  ${d.id}  ${d.name}  (${d.maxInputChannels} ch)  ${d.hostAPIName}`);
      }
    }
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
    norm: values.norm && !values['no-norm'],
    manualSelect: values['manual-select'],
    gapMs: Number(values['gap-ms']),
    pcChannel: Number(values['pc-channel']) - 1,
    trim: values.trim && !values['no-trim'],
    slice: values.slice && !values['no-slice'],
    retry: values.retry && !values['no-retry'],
    skipExisting: values['skip-existing'],
    pat: values.pat,
    patGm: !values['pat-raw'],
    patSteps: Number(values['pat-steps']),
    patAccent: Number(values['pat-accent']),
    audio: values.audio,
    audioDeviceId: values['audio-device'] === undefined ? undefined : Number(values['audio-device']),
    audioRate: Number(values['audio-rate']),
    audioLr: values['audio-lr']
      ? values['audio-lr']
          .split(',')
          .map((s) => Number(s.trim()) - 1)
      : null,
  };

  if (options.bpm !== undefined && (!Number.isFinite(options.bpm) || options.bpm <= 0)) {
    console.error('--bpm musi być liczbą > 0');
    return 2;
  }

  const invalidAudioLr =
    options.audioLr !== null &&
    (options.audioLr.length !== 2 ||
      options.audioLr.some((c) => !Number.isInteger(c) || c < 0 || c >= AUDIO_CHANNELS));
  if (invalidAudioLr) {
    console.error('--audio-lr musi podawać dwa kanały 1..${AUDIO_CHANNELS} (np. 5,6).');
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
  AudioRecorder,
  FACTORY_RHYTHMS,
  GM_DRUM_NOTES,
  buildMidiFile,
  buildNormalizedMidi,
  buildPat,
  notePairs,
  parseRange,
  rhythmByNumber,
  rhythmRecipe,
  safeName,
  sliceSections,
  detectBeatsPerBar,
  writeStereoWav,
};





