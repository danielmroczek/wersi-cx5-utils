#!/usr/bin/env node
/**
 * Interaktywne mapowanie instrumentów WERSI CX 5 na numery nut MIDI.
 *
 * Tabela w instrukcji (nuty 36–64) jest tylko przykładem: zawiera duplikaty
 * (41/43, 42/44, 45/47, 54/60...) i nie obejmuje wszystkich 27 instrumentów.
 * Jedyne pewne źródło to sam instrument, dlatego ten skrypt prowadzi przez
 * wszystkie 27 dźwięków, podpowiada który przycisk nacisnąć i zapisuje
 * przychodzące Note On z MIDI OUT.
 *
 * Przygotowanie CX 5:
 *   - CX 5 MIDI OUT → interfejs → komputer
 *   - PAD/MIDI (2) → 2ND FUNCT. (3) aż do „TRANS INSTR MIDI” → PAD/MIDI (2)
 *     (na wyświetlaczu „T”); może też być „SM + TR Instr. MIDI” („MSYT”).
 *
 * Użycie:
 *   node map-instruments.mjs --checklist
 *   node map-instruments.mjs --list
 *   node map-instruments.mjs --out instrument-map.json
 */

import { writeFile } from 'node:fs/promises';
import { emitKeypressEvents } from 'node:readline';
import { parseArgs } from 'node:util';
import { Input, Output } from '@julusian/midi';

const SOFTWARE_PORT = /microsoft gs wavetable|microsoft midi mapper|midi mapper/i;

/**
 * Grupa 3 jest dostępna tylko w trybie Program. W Manual Rhythm (MAN. RH., 13)
 * górny rząd 15–22 gra grupę 1, a dolny 27–34 grupę 2.
 * G3 wybiera się po PGM/LEV (14): 2ND FUNCT. (3) + 13 (etykieta `I GR.3`)
 * albo przez wyłączenie obu diod I. GR. 1 (12) i I. GR. 2 (13).
 */
const GR3 = 'Program: 2ND FUNCT. (3) + 13 → I GR.3';

/**
 * `candidates` = numery nut z tabeli instrukcji, które mogą odpowiadać
 * instrumentowi. Puste = instrukcja nie podaje żadnej nuty.
 * `hint` = 'manual' gdy nazwa zgadza się wprost, 'guess' gdy to interpretacja.
 */
const INSTRUMENTS = [
  { no: 1, name: 'Bass drum, Disco', group: 'I. Gr. 2', button: '15', candidates: [62], hint: 'manual' },
  { no: 2, name: 'Bass drum, Soft', group: 'I. Gr. 1', button: '15', candidates: [61], hint: 'manual' },
  { no: 3, name: 'Snare drum, Soft', group: 'I. Gr. 1', button: '16', candidates: [40], hint: 'manual' },
  { no: 4, name: 'Snare drum, Disco', group: 'I. Gr. 2', button: '16', candidates: [38], hint: 'guess' },
  { no: 5, name: 'Hi-hat closed (stuck)', group: 'I. Gr. 2', button: '17', candidates: [42, 44], hint: 'manual' },
  { no: 6, name: 'Hi-hat open', group: 'I. Gr. 1', button: '17', candidates: [46], hint: 'manual' },
  { no: 7, name: 'Conga high (Bongo Hi)', group: 'I. Gr. 1', button: '20', candidates: [50], hint: 'guess' },
  { no: 8, name: 'Conga low (Bongo Lo)', group: 'I. Gr. 2', button: '20', candidates: [48], hint: 'guess' },
  { no: 9, name: 'Tom tom high', group: 'I. Gr. 1', button: '19', candidates: [45, 47], hint: 'manual' },
  { no: 10, name: 'Tom tom low', group: 'I. Gr. 2', button: '19', candidates: [41, 43], hint: 'manual' },
  { no: 11, name: 'Cymbal ride', group: 'I. Gr. 1', button: '18', candidates: [49], hint: 'manual' },
  { no: 12, name: 'Cymbal soft', group: 'I. Gr. 2', button: '18', candidates: [51], hint: 'guess' },
  { no: 13, name: 'Crash cymbal', group: 'Effect Sel. (12) → grupa 1', button: '24 (CRASH CYM)', alt: `albo ${GR3}, potem 30 (lub 18). Jeśli 24 gra Thriller, przełącz Effect Sel.`, candidates: [52], hint: 'manual' },
  { no: 14, name: 'Rimshot', group: GR3, button: '32 (lub 20)', candidates: [37], hint: 'manual' },
  { no: 15, name: 'Handclap', group: GR3, button: '31 (lub 19)', candidates: [39], hint: 'guess' },
  { no: 16, name: 'Trill (SNAR.ROLL)', group: GR3, button: '28 (lub 16)', candidates: [59], hint: 'guess' },
  { no: 17, name: 'Woodblock', group: GR3, button: '34 (lub 22)', candidates: [54, 60], hint: 'manual' },
  { no: 18, name: 'Bass drum, Rock', group: GR3, button: '27 (lub 15)', candidates: [36], hint: 'guess' },
  { no: 19, name: 'Cowbell high', group: GR3, button: '33 (lub 21)', candidates: [58], hint: 'manual' },
  { no: 20, name: 'Cowbell low', group: 'I. Gr. 1', button: '22', candidates: [56], hint: 'manual' },
  { no: 21, name: 'Maracas', group: GR3, button: '29 (lub 17)', candidates: [57], hint: 'manual' },
  { no: 22, name: 'Brush', group: 'I. Gr. 2', button: '21', candidates: [53], hint: 'manual' },
  { no: 23, name: 'Tambourine', group: 'I. Gr. 1', button: '21', candidates: [55], hint: 'manual' },
  { no: 24, name: '"Hey"', group: 'Effect Sel. (12) → grupa 2', button: '24', candidates: [63], hint: 'manual' },
  { no: 25, name: '"Aha"', group: 'Effect Sel. (12) → grupa 2', button: '25', candidates: [64], hint: 'manual' },
  { no: 26, name: 'Timpani', group: '2nd Function (3) → Timpani (1)', button: '15–31', timpani: true },
  { no: 27, name: 'Synthedrum', group: 'Effect Sel. (12) → grupa 2', button: '26 (SYNTHE DR)', alt: 'albo I. Gr. 2 + 34 (lub 22, SYN.TOM). Jeśli 26 gra Clap, przełącz Effect Sel.', candidates: [], hint: 'guess' },
];

// --------------------------------------------------------------------------- ui

const fmt = (value, width) => String(value ?? '').padEnd(width);

function parseNumberList(spec, min, max) {
  return spec
    .split(',')
    .flatMap((chunk) => {
      const part = chunk.trim();
      if (!part) return [];
      const [from, to] = part.split('-').map(Number);
      if (to === undefined) return [from];
      return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    })
    .filter((n) => Number.isInteger(n) && n >= min && n <= max);
}

const parseRange = (spec) => parseNumberList(spec, 1, INSTRUMENTS.length);
const parseNotes = (spec) => parseNumberList(spec, 0, 127);

function printChecklist() {
  console.log('27 dźwięków CX 5 — co nacisnąć i jaka nuta jest w instrukcji\n');
  console.log('MAN. RH. (13) gra tylko grupy 1 i 2:');
  console.log('  górny rząd 15–22 = grupa 1, dolny rząd 27–34 = grupa 2.');
  console.log('Grupa 3 jest TYLKO w trybie Program:');
  console.log('  0. Wyłącz MAN. RH. (13), jeśli LED świeci.');
  console.log('  1. Zgaś F-RH 1 (5), F-RH 2 (6) i CART (7) — wolna pamięć RAM.');
  console.log('  2. Wybierz wolne miejsce przyciskiem 15–22 lub 27–34.');
  console.log('  3. PROGRAM (1) ×2 → display BEATS TIMES.');
  console.log('  4. Metrum, np. 18,18 (4/4).');
  console.log('  5. PGM/LEV (14) → LED on.');
  console.log('  6. G3: 2ND FUNCT. (3) + 13 (etykieta I GR.3) ALBO wyłącz obie');
  console.log('     diody I. GR. 1 (12) i I. GR. 2 (13).');
  console.log('  7. START/STOP (35); górny i dolny rząd tej samej kolumny');
  console.log('     gra ten sam instrument (dolny ciszej).\n');

  const widths = {
    no: 3,
    name: Math.max(26, ...INSTRUMENTS.map((i) => i.name.length)),
    group: Math.max(24, ...INSTRUMENTS.map((i) => i.group.length)),
    button: Math.max(10, ...INSTRUMENTS.map((i) => i.button.length)),
  };
  const row = (no, name, group, button, notes) =>
    `  ${fmt(no, widths.no + 2)}${fmt(name, widths.name + 2)}${fmt(group, widths.group + 2)}${fmt(button, widths.button + 2)}${notes}`;

  console.log(row('#', 'Instrument', 'Grupa', 'Przycisk', 'Nuta wg instrukcji'));
  console.log(`  ${'-'.repeat(widths.no + widths.name + widths.group + widths.button + 8 + 18)}`);
  for (const inst of INSTRUMENTS) {
    const notes = inst.timpani ? 'brak (13 dźwięków)' : inst.candidates.length ? inst.candidates.join('/') : 'brak';
    const suffix = inst.hint === 'guess' && inst.candidates.length ? ' (?)' : '';
    console.log(row(inst.no, inst.name, inst.group, inst.button, `${notes}${suffix}`));
  }
  console.log('\n(?) = nazwa w tabeli instrukcji nie pasuje wprost — trzeba sprawdzić.');
  console.log('\nEfekty: Effect Sel. (12) przełącza grupę 1/2 (sprawdź, co gra przycisk 24/25/26):');
  console.log('  grupa 1: 24 Crash Cym, 25 Thriller, 26 Clap');
  console.log('  grupa 2: 24 Hey, 25 Aha, 26 Synthe Drum');
  console.log('Timpani: 2nd Function (3), potem Timpani (1); przyciski 15–31 grają 13 dźwięków.');
  console.log('\nGdy G3 nie chce się wybrać na panelu, wyślij nuty z komputera:');
  console.log('  CX 5 w REC INSTR MIDI („R”) → node map-instruments.mjs --send 37,57');
  console.log('  (37 = Rimshot, 57 = Maracas; RX CHAN musi zgadzać się z --channel).');
}

function printInstrument(inst, index) {
  console.log(`\n[${index}/${INSTRUMENTS.length}] ${inst.name}`);
  console.log(`  Grupa: ${inst.group} | przycisk: ${inst.button}`);
  if (inst.alt) console.log(`  Alternatywnie: ${inst.alt}`);
  if (inst.timpani) {
    console.log('  Włącz tryb Timpani i zagraj kolejno wszystkie 13 dźwięków (od najniższego).');
    console.log('  Enter = zakończ, r = wyczyść, s = pomiń, q = zakończ całość.');
  } else {
    console.log('  Zagraj ten instrument na CX 5.  [s = pomiń, r = pokaż ponownie, q = zakończ]');
  }
}

function describeHit(inst, hit) {
  const channel = (hit.status & 0x0f) + 1;
  const base = `nuta MIDI ${hit.note} (kanał ${channel}, velocity ${hit.velocity})`;
  if (inst.timpani || inst.candidates.length === 0) return `${base}  ℹ brak nuty w tabeli instrukcji`;
  if (inst.candidates.includes(hit.note)) return `${base}  ✅ zgodne z instrukcją (${inst.candidates.join('/')})`;
  return `${base}  ⚠ instrukcja podaje ${inst.candidates.join('/')} — to inna nuta!`;
}

// ------------------------------------------------------------------------- input

class NoteInbox {
  #items = [];
  #waiters = [];
  #last = { note: -1, at: 0 };

  push(hit) {
    const now = Date.now();
    if (hit.note === this.#last.note && now - this.#last.at < 400) return; // debounce
    this.#last = { note: hit.note, at: now };
    const waiter = this.#waiters.shift();
    if (waiter) waiter(hit);
    else this.#items.push(hit);
  }

  next() {
    if (this.#items.length > 0) return Promise.resolve(this.#items.shift());
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  clear() {
    this.#items = [];
    this.#last = { note: -1, at: 0 };
  }
}

class Keys {
  #queue = [];
  #waiters = [];
  #onKey;

  constructor() {
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    this.#onKey = (_text, key) => {
      if (key?.ctrl && key.name === 'c') return this.#push('q');
      this.#push(key?.name ?? _text);
    };
    process.stdin.on('keypress', this.#onKey);
  }

  #push(name) {
    const waiter = this.#waiters.shift();
    if (waiter) waiter(name);
    else this.#queue.push(name);
  }

  next() {
    if (this.#queue.length > 0) return Promise.resolve(this.#queue.shift());
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  close() {
    process.stdin.off('keypress', this.#onKey);
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}

function listInputs() {
  const input = new Input();
  const names = Array.from({ length: input.getPortCount() }, (_, i) => input.getPortName(i));
  input.closePort?.();
  return names;
}

function listOutputs() {
  const output = new Output();
  const names = Array.from({ length: output.getPortCount() }, (_, i) => output.getPortName(i));
  output.closePort?.();
  return names;
}

function pickInput(names) {
  const candidates = names.filter((name) => !SOFTWARE_PORT.test(name));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function pickOutput(names) {
  const candidates = names.filter((name) => !SOFTWARE_PORT.test(name));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function openInput(name) {
  const names = listInputs();
  const index = names.indexOf(name);
  if (index < 0) return null;
  const input = new Input();
  input.ignoreTypes(true, true, true); // tylko nuty
  input.openPort(index);
  return input;
}

// ----------------------------------------------------------------------- sending

async function sendNotes(values) {
  const notes = parseNotes(values.send);
  if (notes.length === 0) {
    console.error('--send nie wskazuje żadnej nuty (dozwolone 0–127).');
    return 2;
  }

  const outputs = listOutputs();
  const outName = values['out-port'] ?? pickOutput(outputs);
  if (!outName) {
    console.error('Nie mogę jednoznacznie wybrać portu wyjściowego. Dostępne:\n');
    for (const name of outputs) console.error(`  ${name}`);
    console.error('\nWskaż port przez --out-port <nazwa>.');
    return 1;
  }
  const index = outputs.indexOf(outName);
  if (index < 0) {
    console.error(`Nie ma portu wyjściowego: ${outName}`);
    return 1;
  }

  const channel = Math.max(1, Math.min(16, Number(values.channel) || 16)) - 1;
  const velocity = Math.max(1, Math.min(127, Number(values.velocity) || 100));
  const gap = Math.max(50, Number(values.delay) || 700);

  const output = new Output();
  output.openPort(index);
  console.log(`Port wyjściowy: ${outName} | kanał ${channel + 1} | velocity ${velocity}`);
  console.log('CX 5 ustaw na REC INSTR MIDI (display „R”) i zgodny MIDI RX CHAN.\n');

  try {
    for (const note of notes) {
      output.sendMessage([0x90 | channel, note, velocity]);
      await new Promise((resolve) => setTimeout(resolve, 120));
      output.sendMessage([0x80 | channel, note, 0]);
      console.log(`  wysłano nutę ${note}`);
      await new Promise((resolve) => setTimeout(resolve, gap));
    }
  } finally {
    output.closePort();
  }

  console.log('\nGotowe. Jeśli CX 5 milczy, sprawdź RX CHAN i tryb REC INSTR MIDI.');
  return 0;
}

// ------------------------------------------------------------------------ wizard

async function race(inbox, keys) {
  return Promise.race([
    inbox.next().then((value) => ({ kind: 'note', value })),
    keys.next().then((value) => ({ kind: 'key', value })),
  ]);
}

async function mapInstrument(inst, index, inbox, keys) {
  while (true) {
    printInstrument(inst, index);
    let hit = null;
    while (hit === null) {
      const event = await race(inbox, keys);
      if (event.kind === 'key') {
        if (event.value === 'q') return { quit: true };
        if (event.value === 's') return { skipped: true };
        if (event.value === 'r') break;
      } else {
        hit = event.value;
      }
    }
    if (hit === null) continue; // 'r' przed odebraniem nuty

    console.log(`  → ${describeHit(inst, hit)}`);
    console.log('  Enter = dalej, r = powtórz, s = pomiń, q = zakończ');

    while (true) {
      const key = await keys.next();
      if (key === 'return') return { note: hit };
      if (key === 's') return { skipped: true };
      if (key === 'q') return { quit: true, note: hit };
      if (key === 'r') {
        inbox.clear();
        break;
      }
    }
  }
}

async function mapTimpani(inst, index, inbox, keys) {
  const notes = new Set();
  printInstrument(inst, index);
  while (true) {
    const event = await race(inbox, keys);
    if (event.kind === 'note') {
      if (!notes.has(event.value.note)) {
        notes.add(event.value.note);
        console.log(`  → nuta MIDI ${event.value.note} (kanał ${(event.value.status & 0x0f) + 1})`);
      }
      continue;
    }
    switch (event.value) {
      case 'return':
        return { notes: [...notes].sort((a, b) => a - b) };
      case 'r':
        notes.clear();
        console.log('  Wyczyszczono — zagraj 13 dźwięków od nowa.');
        break;
      case 's':
        return { skipped: true };
      case 'q':
        return { quit: true, notes: [...notes].sort((a, b) => a - b) };
      default:
        break;
    }
  }
}

function resultsToMarkdown(results) {
  const rows = results.map((entry) => {
    const notes = entry.timpani
      ? entry.notes?.length
        ? `${entry.notes[0]}–${entry.notes.at(-1)} (${entry.notes.length})`
        : '—'
      : entry.note ?? '—';
    const expected = entry.timpani
      ? 'brak (13 dźwięków)'
      : entry.candidates?.length
        ? entry.candidates.join('/')
        : 'brak';
    const status = entry.skipped
      ? 'pominięto'
      : entry.note === undefined && !entry.timpani
        ? '—'
        : entry.timpani
          ? entry.notes?.length
            ? 'zapisano'
            : 'brak'
          : entry.candidates?.includes(entry.note)
            ? '✅'
            : entry.candidates?.length
              ? '⚠ inna nuta'
              : 'ℹ poza tabelą';
    return `| ${entry.no} | ${entry.name} | ${entry.group} | ${entry.button} | ${notes} | ${expected} | ${status} |`;
  });
  return [
    '# WERSI CX 5 — mapowanie instrumentów na nuty MIDI',
    '',
    '| # | Instrument | Grupa | Przycisk | Nuta z CX 5 | Nuta wg instrukcji | Status |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

async function writeResults(outPath, results, portName) {
  const payload = {
    generatedAt: new Date().toISOString(),
    port: portName,
    instruments: results,
  };
  await writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  const mdPath = outPath.toLowerCase().endsWith('.json')
    ? `${outPath.slice(0, -5)}.md`
    : `${outPath}.md`;
  await writeFile(mdPath, resultsToMarkdown(results), 'utf8');
  console.log(`\nZapisano: ${outPath}`);
  console.log(`Zapisano: ${mdPath}`);
}

function reportDuplicates(results) {
  const byNote = new Map();
  for (const entry of results) {
    if (entry.note === undefined) continue;
    const list = byNote.get(entry.note) ?? [];
    list.push(entry.name);
    byNote.set(entry.note, list);
  }
  const duplicates = [...byNote.entries()].filter(([, names]) => names.length > 1);
  if (duplicates.length === 0) return;
  console.log('\nUwaga — jedna nuta obsługuje więcej niż jeden instrument:');
  for (const [note, names] of duplicates) console.log(`  ${note}: ${names.join(', ')}`);
}

// ---------------------------------------------------------------------------- cli

const USAGE = `Mapuje 27 instrumentów WERSI CX 5 na numery nut MIDI.

Użycie: node map-instruments.mjs [opcje]

  --checklist           wypisz same podpowiedzi przycisków (bez MIDI)
  --list                wypisz porty MIDI wejściowe i wyjściowe
  --in <nazwa>          port wejściowy (CX 5 MIDI OUT → interfejs)
  --out <plik>          plik wyniku JSON (domyślnie instrument-map.json)
  --start <1-27>        zacznij od wybranego instrumentu
  --only <1-27>         tylko wybrane instrumenty, np. 13 lub 13,26,27
  --send <nuty>         wyślij nuty do CX 5, np. 37,57 albo 36-64
  --channel <1-16>      kanał przy --send (domyślnie 16)
  --velocity <1-127>    velocity przy --send (domyślnie 100)
  --delay <ms>          przerwa między nutami przy --send (domyślnie 700)
  --out-port <nazwa>    port wyjściowy przy --send
  -h, --help            ta pomoc

CX 5 musi nadawać nuty: PAD/MIDI (2) → 2ND FUNCT. (3) do „TRANS INSTR MIDI”
→ PAD/MIDI (2). Kanał TX nie ma znaczenia, skrypt czyta wszystkie.

Do wysyłania: CX 5 w REC INSTR MIDI („R”) i zgodny MIDI RX CHAN.
`;

const CLI_OPTIONS = {
  checklist: { type: 'boolean', default: false },
  list: { type: 'boolean', default: false },
  in: { type: 'string' },
  out: { type: 'string', default: 'instrument-map.json' },
  start: { type: 'string', default: '1' },
  only: { type: 'string' },
  send: { type: 'string' },
  channel: { type: 'string', default: '16' },
  velocity: { type: 'string', default: '100' },
  delay: { type: 'string', default: '700' },
  'out-port': { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
};

function parseCli(argv) {
  try {
    return parseArgs({ args: argv, options: CLI_OPTIONS, allowPositionals: false, strict: true }).values;
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exit(2);
  }
}

async function main() {
  const values = parseCli(process.argv.slice(2));

  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (values.checklist) {
    printChecklist();
    return 0;
  }
  if (values.send) return sendNotes(values);

  const inputs = listInputs();
  if (values.list) {
    const outputs = listOutputs();
    console.log('Wejścia MIDI (CX 5 MIDI OUT → interfejs):');
    for (const name of inputs) console.log(`  ${name}`);
    console.log('\nWyjścia MIDI (interfejs → CX 5 MIDI IN):');
    for (const name of outputs) console.log(`  ${name}`);
    return 0;
  }

  const inputName = values.in ?? pickInput(inputs);
  if (!inputName) {
    console.error('Nie mogę jednoznacznie wybrać portu wejściowego. Dostępne:\n');
    for (const name of inputs) console.error(`  ${name}`);
    console.error('\nWskaż port przez --in <nazwa>.');
    return 1;
  }
  if (!process.stdin.isTTY) {
    console.error('Tryb interaktywny wymaga terminala. Użyj --checklist, aby zobaczyć podpowiedzi.');
    return 1;
  }

  const input = openInput(inputName);
  if (!input) {
    console.error(`Nie mogę otworzyć portu: ${inputName}`);
    return 1;
  }

  const start = Math.max(1, Math.min(INSTRUMENTS.length, Number(values.start) || 1));
  const only = values.only ? parseRange(values.only) : null;
  if (only && only.length === 0) {
    console.error('--only nie wskazuje żadnego instrumentu (dozwolone 1–27).');
    return 2;
  }
  const selected = only
    ? INSTRUMENTS.filter((inst) => only.includes(inst.no))
    : INSTRUMENTS.slice(start - 1);
  const inbox = new NoteInbox();
  const keys = new Keys();
  input.on('message', (_deltaTime, message) => {
    const [status = 0, note = 0, velocity = 0] = message;
    if ((status & 0xf0) !== 0x90 || velocity === 0) return;
    inbox.push({ status, note, velocity });
  });

  console.log(`Port wejściowy: ${inputName}`);
  console.log('Ustaw CX 5: PAD/MIDI (2) → 2ND FUNCT. (3) do „TRANS INSTR MIDI” → PAD/MIDI (2).');
  console.log('MAN. RH. (13) = grupa 1 (góra 15–22) + grupa 2 (dół 27–34).');
  console.log('Grupa 3 tylko w Program: wyłącz MAN. RH. (13); zgaś F-RH 1 (5),');
  console.log('F-RH 2 (6), CART (7); wybierz miejsce 15–22/27–34 → PROGRAM (1) ×2');
  console.log('→ metrum → PGM/LEV (14); G3 = 2ND FUNCT. (3) + 13 albo wyłącz');
  console.log('obie diody I. GR. 1/2. Potem START/STOP (35).');
  console.log('Naciśnij q, aby przerwać i zapisać to, co już zmierzono.\n');

  const results = only ? [] : INSTRUMENTS.slice(0, start - 1).map((inst) => ({ ...inst, skipped: true }));
  try {
    for (const inst of selected) {
      const outcome = inst.timpani
        ? await mapTimpani(inst, inst.no, inbox, keys)
        : await mapInstrument(inst, inst.no, inbox, keys);

      results.push({ ...inst, ...outcome });
      if (outcome.quit) {
        console.log('\nPrzerwano — zapisuję częściowy wynik.');
        break;
      }
    }
  } finally {
    keys.close();
    input.closePort();
  }

  await writeResults(values.out, results, inputName);
  reportDuplicates(results);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}

export { INSTRUMENTS, printChecklist, resultsToMarkdown };
