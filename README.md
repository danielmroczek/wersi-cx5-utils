# wersi-cx5-utils

A collection of scripts/utilities for scraping content out of the **WERSI Drum Composer CX 5**
and moving it into the digital domain: MIDI (`.mid`), text patterns (`.pat`),
with multitrack WAV/audio stems planned.

The goal is simple: **squeeze as much as possible out of the CX 5** and bring it into
the digital world — patterns, rhythms, note mappings, and eventually audio.

Companion project with hardware documentation and MIDI protocol details:
[wersi-cx5-manual](https://github.com/danielmroczek/wersi-cx5-manual).

## Utilities

| Script | Purpose |
|---|---|
| [`capture-rhythms.mjs`](capture-rhythms.mjs) | Batch capture of factory rhythms (main, intro, break, ending) from MIDI OUT into `.mid` / `.pat` files |
| [`map-instruments.mjs`](map-instruments.mjs) | Wizard for mapping the 27 CX 5 percussion sounds to MIDI note numbers (in practice: the mapping was verified by hand; the script is kept for reference) |
| [`instrument-map.json`](instrument-map.json) / [`instrument-map.md`](instrument-map.md) | The verified CX 5 → MIDI note mapping |

Design goals: no dependency on a DAW, one constant capture procedure, hardware handshake
details (Program Change, MIDI modes, channels) documented in [wersi-cx5-manual](https://github.com/danielmroczek/wersi-cx5-manual).

---

## 1. What is possible and what is not

It is **not** possible to dump the rhythms "as files". The CX 5 has no bulk dump, no SysEx and no disk connector —
the only data outputs are the cassette, the RAM cartridge and **MIDI OUT**. The cartridge can only be read by the CX 5 itself,
so the only route to a computer is a **real-time capture over MIDI OUT**.

| You want | Possible? | How |
|---|---|---|
| Drum patterns as MIDI (notes + velocity + timing) | ✅ | capture from MIDI OUT |
| Intro / break / ending as separate phrases | ✅ | triggered from the panel during recording |
| Controlling rhythm selection from the computer | ✅ | Program Change, channel 15 |
| Sounds (samples) | ⚠️ audio only | record the 8 studio outputs in parallel |
| Original tempo (Tempomat) of each rhythm | ⚠️ | in the file name / marker, not in the data |
| Programming rhythms (editing) | ❌ | no memory access |

### Note about "endings"
The CX 5 **has no separate ending pattern**. Each rhythm consists of:

- two alternating bars (A / B) — this is the main pattern,
- an **intro** (1 bar, before the pattern),
- a **break / fill** (the `INTRO/BREAK` button #23).

You obtain the ending with the **Break Ending** function (software V2.2): while playing, press
`2ND FUNCTION` — the CX 5 plays a break from the next bar and stops by itself. This is exactly what we record
as the "ending". With the older software the ending = break + manual STOP.

---

## 2. Connections

```mermaid
flowchart LR
    subgraph PC["Computer (Windows)"]
        AB["capture-rhythms.mjs"]
    end
    subgraph FR["Focusrite"]
        FO["MIDI OUT"]
        FI["MIDI IN"]
    end
    subgraph CX["WERSI CX 5"]
        CI["MIDI IN"]
        CO["MIDI OUT"]
    end
    AB -->|USB| FR
    FO -->|DIN 5-pin| CI
    CO -->|DIN 5-pin| FI
```

- **Focusrite MIDI OUT → CX 5 MIDI IN** — clock + rhythm selection (Program Change).
- **CX 5 MIDI OUT → Focusrite MIDI IN** — drum notes.
- Use DIN 5-pin cables, max. ~15 m. If your Focusrite has no DINs (e.g. Scarlett 2i2),
  you need a cheap USB-MIDI interface (e.g. M-Audio Uno).
- In parallel it's worth connecting the CX 5's **studio outputs 1–8** to the interface's line inputs —
  you get audio stems as a backup and sampling material.

---

## 3. CX 5 configuration (once, before the session)

### 3.1 MIDI channels

1. `PAD/MIDI` (2) — the LED blinks.
2. `PROGRAM` (1) several times, until `MIDI RX CHAN` appears.
3. With buttons `15–22` / `27–34` set **RX = 15** (15 = the channel on which the CX 5 listens for
   Program Change to select a rhythm).
4. `PROGRAM` (1) again → `MIDI TX CHAN`, set **TX = 16** (from the factory the CX 5 transmits on channel 16).
5. `PAD/MIDI` — the LED goes dark, settings saved.

### 3.2 Transmission + sync mode

1. `PAD/MIDI` (2) — the LED blinks.
2. `2ND FUNCT.` (3) **three times**, until `SM + TR Instr. MIDI` appears.
3. `PAD/MIDI` — the LED goes dark.

**`MSYT`** will appear on the display. This is the mode we use — details in section 4.

### 3.3 Other settings

- **Tempomat (9) — OFF.** You want all rhythms to run at one, constant tempo
  (e.g. 120 BPM) — then the clips sit evenly on the grid, and you can recreate tempo differences later.
- **Speed** — set it firmly, don't touch it during the session (Tempomat off = tempo from the slider).
- **Pitch (8) — OFF.** Active pitch detunes the hi-hat and cymbal sounds.
- **Selector (4), F-RH 1 (5), F-RH 2 (6)** — the factory offers 64 rhythms:
  16 buttons × 2 groups (F-RH 1 / F-RH 2) × 2 selector positions.

---

## 4. MIDI modes — control and monitoring at the same time

The CX 5 has **one active MIDI mode at a time**. You select modes in the menu
`PAD/MIDI` → `2ND FUNCT.` (cycles through the list) → `PAD/MIDI`:

| Menu entry | Symbol | Clock reception | Note transmission | Note reception |
|---|---|---|---|---|
| `TRANSM SYNC MIDI` | `SM` | — | — (clock only) | — |
| `REC SYNC MIDI` | `MSY` | ✅ | — | — |
| `SM + TR Instr. MIDI` | `MSYT` | ✅ | ✅ | — |
| `TRANS INSTR MIDI` | `T` | — | ✅ | — |
| `REC INSTR MIDI` | `R` | — | — | ✅ |
| `TR + REC INST MIDI` | `RT` | ✅ | ✅ | ✅ |
| `MIDI THROUGH` | `TU` | — | ✅ (pass-through) | ✅ |

### 4.1 Is there a mode where "a script controls it and simultaneously receives MIDI"?

**Yes — `SM + TR Instr. MIDI`** (shown on the display as `MSYT`). That is exactly this mode:

- it receives **Clock / Start / Stop** (F8 / FA / FC) — the computer is the tempo and transport master,
- it transmits **all percussion events** (note + velocity) on MIDI OUT,
- at the same time it accepts **Program Change on channel 15** to select the rhythm.

Confirmation in the manual (chapter "Computer Controls CX 5 and Receives Instruments"):
*"The CX 5 starts and sends all percussion MIDI events to the sequencer."* — with a two-way connection
and the clock enabled from the computer.

### 4.2 Program Change — what is documented

Format (chapter 9.7):

```
CE 00xxxxxx      ; Program Change, channel 15, codes 0–63
```

| Code | Effect |
|---|---|
| `0–15` | rhythms 1–16 (upper layer, F-RH 1) |
| `16–31` | same + `SELECTOR` → rhythms 17–32 |
| `32–63` | **undocumented** |

The manual states that the "Rec. Sync. MIDI" mode is required for PC. `MSYT` includes sync reception,
so PC **should** work — but this is not stated explicitly. It's a 2-minute test.

### 4.3 Break / intro over MIDI — the real hole

The manual promises: *"You can control rhythm selection and **Intro/Break** from an external
instrument"*, then describes **only** the rhythm selection format. The codes `32–63` are undocumented
and that is the only chance that intro/break resides there (alternatively: F-RH 2 rhythms).

If the break cannot be triggered over MIDI, there remain two routes:

- **Manually on cue** — that's how the script works (`[BREAK] Enter = start; tap INTRO/BREAK`).
- **Footswitch input** (15-pin, added in V2.0): one switch = Start/Stop,
  the other = Intro/Break. It can be shorted with a MIDI-controlled relay — the only fully
  deterministic way of automating the break.

> **Rhythm selection over MIDI does not work in `MSYT`** (see 4.5 — verified on hardware).
> Therefore by default use `--manual-select` (you click the rhythm on the panel, the script only records),

### 4.4 Test protocol (5 minutes, before the actual session)

1. `MSYT`, RX = 15, TX = 16.
2. Script as clock master (`--probe`) → `Play`. The CX 5 starts and **returns** note data
   → bidirectionality confirmed.
3. Send PC `0…15` **during playback** — does the rhythm switch?
4. Send PC `32…63` — note the reaction (group change? break? nothing?).
5. Repeat 3–4 with the CX 5 **stopped** — it may behave differently.

Automatically: `node capture-rhythms.mjs --pc-scan` will run through all 64 codes and print
the signature of each one (set of notes + hit count). Codes with identical signatures = the same rhythm.
You still have to read the names off the display — the script cannot see it.

### 4.5 Test result on hardware (2026-11-21)

Verified on a connected CX 5, mode `MSYT`:

**What works:** the CX 5 starts on `FA` + `F8` from the computer and transmits notes on MIDI OUT.
Notes come out on **channel 16** (`0x9F`), not 10 — set the mapping in your DAW to 16 or `All`.
Bidirectionality confirmed, recording to `.mid` works.

**What doesn't work:** switching rhythms with Program Change.

| Test | Result |
|---|---|
| PC `0–7` on channel 15 (`0xCE`, per the manual) | no rhythm change |
| PC `0–7` on channel 16 (`0xCF`) | no rhythm change |
| PC `0` on all 16 channels | no reproducible change |
| **control:** 8 passes without any PC | identical pattern `38,42,46,62` every time |

Method: 8 s (4 bars @ 120 BPM) per measurement, comparing the set of notes. The control without PC gave
8/8 identical results, so the measurement is trustworthy — and none of the PC codes changed the note set.

One pass during the test showed a different rhythm (`38,42,46,48,49,50,52,54,57,62`),
but it could not be reproduced — most likely an accidental change on the panel, not an effect of PC.

**Conclusion:** in `MSYT` mode, rhythm selection via Program Change **does not work** on this unit.
The manual requires the "Rec. Sync. MIDI" mode (`MSY`) for PC, which does not transmit notes — so you cannot
have both at once. What remains:

- **Manual rhythm selection on the panel** + `--manual-select` (the script only records) — section 5.

To check when convenient: whether PC works in `MSY` mode (without note transmission) — that would
confirm that the block is the mode, not the channel. Test: switch to `REC SYNC MIDI`, send
PC `0`…`7`, watch the rhythm name on the display.

---
## 5. Node script (`capture-rhythms.mjs`)

An automaton: it sends the clock itself, selects rhythms via Program Change, records and writes `.mid`
files with `INTRO / MAIN / BREAK / ENDING` markers. The intro, break and ending still require
**pressing a button on the panel** — the script tells you when.

**Requirements:** Node **26+** (uses `import.meta.main`, `Map.groupBy`, top-level await).

### 5.1 Installation

```powershell
npm install
```

The only dependency: [`@julusian/midi`](https://www.npmjs.com/package/@julusian/midi)
(bindings to RtMidi, prebuilds for Windows — no compiler needed).

### 5.2 Ports

```powershell
node capture-rhythms.mjs --list
```

If the system has one "real" MIDI port (e.g. `Focusrite USB MIDI`), the script picks
it automatically (skips `Microsoft GS Wavetable Synth`). Otherwise indicate `--in` / `--out-port` manually.

### 5.3 Calibration (MANDATORY first)

```powershell
node capture-rhythms.mjs --probe --rhythms 1 --manual-select
node capture-rhythms.mjs --pc-scan --rhythms 1
```

`--probe` records 2 bars and prints `note → hit count`. Compare with the table in section 6.
If the numbers don't match — your CX 5 has a different offset depending on the software version; the raw numbers
stay in the files, so you lose nothing, you just fix the preset in your Drum Rack.

`--pc-scan` walks through codes `0–63` and shows what each one triggers (section 4.4).

### 5.4 Tempo and rhythm numbering

**The number in `--rhythms` is the position in the table from the appendix to the manual**
(`Appendix Rhythm List and Default Tempos`) — from `1` (Disco 1, RH 1) to `64` (Slow Waltz, RH 2).
The script knows the entire table: name, button, F-RH group, SELECTOR state, **factory tempo**
and time signature.

**By default it records at the factory tempo.** For rhythm 5 (`Disco 3`) the clock runs at 109 BPM,
and `109` lands in the `.mid` header. You don't have to set anything — `--bpm` is only used to force
a different tempo:

```powershell
node capture-rhythms.mjs --rhythms 5 --manual-select              # 109 BPM (factory)
node capture-rhythms.mjs --rhythms 5 --manual-select --bpm 96      # forced 96 BPM
```

Why this works: in `MSYT` mode the CX 5 **listens to the clock from the computer** (the `Speed` slider is
inactive), so sending a clock at the factory tempo reproduces the rhythm's original speed.

The time signature also comes from the table: `6/8 March` (no. 27) goes as 3 quarter notes per bar
(12 steps, as in the manual), `5/4` (no. 52) as 5, waltzes (no. 61–64) as 3.
Forcing: `--beats-per-bar`.

**Meter is auto-detected from the recorded loop.** When slicing is on, the script re-derives the
meter (3/4, 4/4, 5/4 — the configurable set on the CX 5) from how well the pattern decomposes into
repeating whole bars, and logs an override if it differs from the table. `--beats-per-bar` still wins
over both the table and the detection.

Notes:

- The tempos in the table come from the appendix to the manual. If your unit has different software, verify
  them with the Tempomat (9) and correct in `FACTORY_RHYTHMS` in the script.
- The time signature of the waltzes (3/4) is **inferred** from the name — the appendix does not give the meter directly.
- The CX 5's tempo range is approx. **20–233 BPM**.

### 5.5 Capturing a single rhythm (all sections)

`--sections` by default includes all four sections, and `--split` is **on by default**,
so it suffices to give the rhythm number:

```powershell
node capture-rhythms.mjs --rhythms 5 --manual-select --pat --out out
```

The script **prints a panel recipe** for the given rhythm:

```
=== Rytm 5: Disco 3 ===
Panel   : przycisk 16 (DISCO 3 / L-DISCO)
Grupa   : F-RH 1 - nacisnij 5
SELECTOR: wylaczony (4) - gorna nazwa na przycisku
Tempo   : 109 BPM (fabryczne, Tempomat 9)
Metrum  : 4/4
```

Run-through (one invocation, four recordings):

| Step | What the script does | What you do |
|---|---|---|
| 1 | prints the recipe for the rhythm | you set up **rhythm 5** as instructed, Enter |
| 2 | records 3 bars of intro | with the rhythm **stopped** you press `INTRO/BREAK` — the recording starts itself on the first note |
| 3 | records 4 bars of the pattern | nothing |
| 4 | records 3 bars of break | after the start you tap `INTRO/BREAK` in bar 1 |
| 5 | records 4 bars of ending | after the start you press `2ND FUNCTION` in bar 1 |

After each section (when `--retry`, on by default) the script asks:

```
  [INTRO] Recorded (42 events). Enter = OK, R = re-record, S = skip this section
```

The answer is read **as a single keypress** — press the key, no Enter needed. Acknowledge-only
prompts (start the section, select the rhythm) also advance on any key.

- **Enter** — accept the take and move to the next section.
- **R** — something went wrong (e.g. you tapped the button incorrectly) → the script
  **re-records that same section**. You can repeat it as many times as needed.
- **S** — skip this section (it will not be written).

This lets you redo a single segment without aborting the whole run. Disable the prompts
with `--no-retry`.

Result — **a separate file per section, named as in the manual**:

```
out/05-disco-3-intro.mid      out/05-disco-3-intro.pat
out/05-disco-3-main.mid       out/05-disco-3-main.pat
out/05-disco-3-break.mid      out/05-disco-3-break.pat
out/05-disco-3-ending.mid     out/05-disco-3-ending.pat
```

**Normalized MIDI.** By default the script also writes a normalized copy of each MIDI file,
with `-norm` in the name (`05-disco-3-main.norm.mid`). It is the same recording but:
- instruments are translated to the **General MIDI drum map** (`GM_DRUM_NOTES`), so every
  bass-drum variant lands on 36, every snare on 38, Synthe Low on the low tom, and so on;
- both note **start and end are quantized to a 16th-note grid**, so the file plays exactly on
  the grid and loops cleanly;
- **original velocity is kept**.

This gives you a play-ready track that drops straight into a drum rack. Disable with
`--no-norm`. Raw note numbers/timing stay in the `-main.mid` files (no suffix).

Naming scheme: `<no.>-<name from the manual>-<section>`. Spaces and special characters → `-`, lowercase:
`Rock'n'R` → `rock-n-r`, `6/8 March` → `6-8-march`. The leading number distinguishes twin
names (nos. 1 and 2 are both "Disco 1", in RH 1 and RH 2).

Each file contains **only its own section's content**. The recording windows are deliberately
generous, so the script cuts out whatever the CX 5 played around it:

| Section | What lands in the window | What is kept |
|---|---|---|
| intro | intro + beginning of MAIN | the intro alone |
| main | the A/B pattern recorded 2+ times | one repetition of that pattern |
| break | MAIN + fill + back to MAIN | the fill alone |
| ending | MAIN + fill + silence after the auto-stop | the fill alone |

Bars are compared on bar boundaries: a bar matching the main pattern (`MAIN` from the same
run) and an empty bar are dropped. That turns every file into a clean loop of its section.
The script reports what it cut:

```
  MAIN: 4 takty -> 2 takty (najkrótsza pętla)
  INTRO: 3 takty -> 1 takt (z końca: 1 × MAIN)
  BREAK: 3 takty -> 1 takt (faza +4 kroków, z początku: 1 × MAIN, z końca: 1 × MAIN)
  ENDING: 4 takty -> 1 takt (z początku: 1 × MAIN)
```

**Shortest loop.** The script compares consecutive bars (`bar k` with `bar k − p`) and picks
the smallest `p` that repeats over the whole take. The unit is always whole bars, so a loop
never shrinks below one bar (16 steps in 4/4). Disco 3 → 1 bar, L-Disco → 2 bars. The rule
applies to every section: a fill that was recorded twice keeps a single copy. At least two
repetitions are required — a take that plays once is left alone.

The CX 5 plays a **transition (startup) bar** — a roll/pickup that is not part of the loop but
can land at the start of a MAIN take. The script skips it: it finds the period over the bars
that actually repeat, then keeps those and drops the transient. The log shows this as
`z początku: 1 takt przejście`.

**Bar phase.** After `Stop`/`Start` the CX 5 resumes from wherever it was stopped, so
consecutive takes begin at an arbitrary point of the bar — `main` and the fills do not share a
grid (in practice they can differ by a whole beat). Before cutting, the script therefore
aligns every take with the `MAIN` pattern (comparing bars note by note and step by step) and
cuts on the CX 5's bar line rather than on the recording window. Without that, the MAIN
fragment inside the intro/break landed mid-bar and went unrecognised.

**Intro without Enter.** In `SM + TR Instr. MIDI` mode, pressing `INTRO/BREAK` while stopped
sends the first-beat notes (kick + the rest) immediately, and the following ones wait for the
MIDI clock. So for `intro` the script does not wait for Enter — it listens right away: the
first incoming note starts the clock and its time becomes `t = 0` on export. That way the
intro's first beat is captured (instead of lost) and the take begins at the start of the
intro. If no note arrives within 20 s the clock is fed anyway (with t = 0 marked at that
point).

If a section's last bar is truncated (too few bars in the window), the script warns:
`ostatni takt urwany (nagraj więcej: --bars-break +1)`.

Disable with `--no-slice`. Without a `MAIN` take in the same run (e.g. `--sections intro,break`)
only silence can be detected, and the script warns about it.

The CX 5's latency after the `Start` message (a few ms) is compensated by default: only an
offset smaller than a quarter of a grid step is removed, so a section that opens with a rest
keeps that rest and still loops from bar 1. Disable with `--no-trim`.

Other variants:

```powershell
node capture-rhythms.mjs --rhythms 5 --manual-select --no-split   # one .mid with markers
node capture-rhythms.mjs --rhythms 5 --manual-select --sections main --bars 8
```

### 5.6 Capturing everything

```powershell
node capture-rhythms.mjs --out out --manual-select --pat --rhythms 1-64
```

Each rhythm runs at its factory tempo and with its own time signature.

Run-through for each rhythm:

1. `INTRO` — "press INTRO/BREAK with the rhythm stopped, then Enter".
2. `MAIN` — no interaction, 4 bars.
3. `BREAK` — "after the start tap INTRO/BREAK in bar 1".
4. `ENDING` — "after the start press 2ND FUNCTION in bar 1".

Result: `out/01-disco-1-intro.mid`, `…-main.mid`, `…-break.mid`, `…-ending.mid` — and so on for
each of the 64 rhythms (256 MIDI files).

Resuming in batches: give a range and add `--skip-existing` so already-captured rhythms are
skipped instead of re-recorded:

```powershell
node capture-rhythms.mjs --out out --manual-select --pat --rhythms 17-64 --skip-existing
```

Before each rhythm the script prints the panel recipe (button, F-RH, SELECTOR) and the tempo.
The whole list is in section 9.

> **Run it from a real terminal.** When stdin is not a TTY, the script skips the questions
> and records without waiting — with `intro/break/ending` this will end in empty sections.

### 5.7 Options

| Option | Default | Meaning |
|---|---|---|
| `--rhythms` | `1-64` | ordinal numbers from the rhythm table, e.g. `5`, `1-16`, `1-16,33` (alias: `--rhythm`) |
| `--bpm` | the rhythm's factory tempo | forced recording tempo (clock sent + `.mid` header) |
| `--beats-per-bar` | the rhythm's time signature | forced time signature (`3`, `4`, `5`, `6`) |
| `--bars` | `4` | bars of the main pattern |
| `--bars-intro` | `3` | bars of the intro |
| `--bars-break` | `3` | bars of the break |
| `--bars-ending` | `4` | bars of the ending |
| `--sections` | `intro,main,break,ending` | which sections to record |
| `--no-split` | off | one file per rhythm with markers instead of 4 separate ones |
| `--no-slice` | off | don't cut foreign bars or shorten to the shortest loop |
| `--no-trim` | off | don't compensate the CX 5 start latency |
| `--no-norm` | off | don't write a normalized MIDI copy (GM + 16th grid) |
| `--no-retry` | off | don't ask after each section (Enter/R/S) |
| `--skip-existing` | off | skip rhythms whose main output file already exists in `--out` |
| `--manual-select` | off | you select the rhythm on the panel, not via Program Change |
| `--gap-ms` | `400` | pause between sections |
| `--out` | `out` | output directory |
| `--name` | name from the manual | override the file's base name (useful for F-RH 2) |
| `--pat` | off | also save `.pat`, one per section |
| `--pat-raw` | off | keep the original CX 5 notes in `.pat` (no normalization to GM) |
| `--pat-steps` | `4` | steps per hit (4 = 16 steps in 4/4) |
| `--pat-accent` | `100` | velocity threshold from which a step lands on the `AC` line |
| `--audio` | off | also record a stereo WAV (48 kHz) from Focusrite channels 5/6 (MME) |
| `--audio-device` | auto | force the audio input id (default: auto-detect Focusrite) |
| `--audio-rate` | `48000` | WAV sample rate |
| `--audio-lr` | `5,6` | L/R channels on the input (1-based) |
| `--pc-channel` | `15` | Program Change channel |
Examples:

```powershell
node capture-rhythms.mjs --sections main --rhythms 1-64      # only patterns, factory tempos
node capture-rhythms.mjs --rhythms 1-16 --manual-select       # 16 rhythms, 4 files each
node capture-rhythms.mjs --rhythms 52 --pat                   # 5/4, 168 BPM from the table
node capture-rhythms.mjs --rhythms 5 --bpm 96 --pat           # forced 96 BPM
node capture-rhythms.mjs --rhythms 5 --audio                 # also a WAV from the Focusrite
```

### 5.8 Audio (`--audio`)

Besides MIDI/PAT the script can write a **stereo WAV** captured at the same time as the
sections (Focusrite inputs 5/6 → L/R, 48 kHz, 16 bit):

```powershell
node capture-rhythms.mjs --rhythms 5 --audio --pat --out out
```

One file per section, next to the `.mid`/`.pat`:

```
out/05-disco-3-main.wav     out/05-disco-3-intro.wav
out/05-disco-3-break.wav    out/05-disco-3-ending.wav
```

- Audio is recorded in parallel with the MIDI section (same clock run), so the WAV length
  matches the **recording window**: the section plus one extra MAIN bar at the end (in case
  a note rings out), and `ending` gets +2 bars (including a bar of silence after the
  auto-stop). MIDI/PAT stay trimmed to the clean loop — the WAV keeps those extra bars.
- The Focusrite input (≥ 8 channels) is auto-detected. With multiple interfaces, force one
  with `--audio-device <id>` (see `--list-audio`).
- L/R channels default to `5,6` (1-based); set `--audio-lr 3,4` if your drums are wired
  differently.
- Driver note: the bundled PortAudio (MME/WASAPI) does **not** include ASIO, so capture uses
  MME/WASAPI with the Focusrite's native audio. Full ASIO (lower latency) requires a separate
  PortAudio build with the ASIO SDK and is not enabled by default.

### 5.9 `.pat` files

Format compatible with [drum-patterns](../drum-patterns/README.md) and
[pat2midi](../pat2midi/README.md): one row = instrument, `x` = hit, `-` = rest,
optional `AC` line = accents.

```
46 --------------x-----------x---x-
42 x-x-x-x-x-x-x---x-x-x-x-x---x---
38 ----x-------x-------x-------x---
36 x---x---x---x---x---x---x---x---
AC ----x-------x-------x-------x---
```

- **Row order:** from the highest note to the lowest — the bass (36) at the bottom,
  the `AC` line always last.
- **Notes are normalized to General MIDI.** The CX 5 sends variants of the same
  instrument under different numbers (3 basses: 36/61/62, 2 snares: 38/40, 2 closed
  hi-hats: 42/44, etc.). In `.pat` they all map to a single GM note, and their steps
  are merged — e.g. KICK (36, 61, 62) always as `36`, snare (38, 40) as `38`.
  Full table: `GM_DRUM_NOTES` in [capture-rhythms.mjs](capture-rhythms.mjs).
- Sounds without a GM counterpart (Synthedrum, "Hey", "Aha") remain under their original
  number. `--pat-raw` disables normalization and writes notes 1:1 as from the CX 5.
- Grid: `--pat-steps` steps per hit (by default 16 steps per 4/4 bar).
- Notes are quantized to the nearest step — this is deliberate, PAT is a grid, not a timing record.
- Velocity is preserved losslessly only through the `AC` line (a step in which anything played
  ≥ `--pat-accent`). Full velocity stays in `.mid`.
- File names are the same as `.mid`: `<no.>-<name>-intro.pat`, `-main`, `-break`, `-ending`.

Conversion back to MIDI:

```powershell
deno run --allow-read --allow-write --allow-env --allow-net ..\pat2midi\pat2midi.ts out\05-disco-3-main.pat
```

Verified: `01-disco-1-main.pat` → `pat2midi` → the same set of notes on the same steps.

### 5.10 How it works

- **Clock:** `ClockMaster` sends `Start`, then `Clock` (24 PPQN) with drift correction
  (`performance.now()` + `setTimeout`), and finally `Stop`. Timing does not depend on USB jitter.
- **Recording:** `Recorder` stores `performance.now()` for every Note On/Off and converts
  seconds to ticks at `PPQN = 480` — the file comes out perfectly on the grid.
- **Writing:** a custom, minimal SMF writer (format 0) — no dependency on a MIDI
  file library, so markers and exact note lengths are under full control.
- **Audio:** `AudioRecorder` (naudiodon2/PortAudio, MME) captures 8 channels from the
  Focusrite in parallel with the MIDI section, extracts the L/R channels and writes a
  stereo WAV (`writeStereoWav`) — in the same clock run as the MIDI.

---

## 6. CX 5 note mapping (per the manual)

| Note | Instrument | Note | Instrument |
|---|---|---|---|
| 36 | Bass drum 1 | 51 | Synthe Low |
| 37 | Rimshot | 52 | Crash Cymbal |
| 38 | Snare Rock | 53 | Brush |
| 39 | Claps | 54 | Woodblock / Claves |
| 40 | Snare Soft | 55 | Tambourine |
| 41 | Tom Low | 56 | Cowbell Low |
| 42 | Hi-hat closed | 57 | Maracas |
| 43 | Tom Low | 58 | Cowbell High |
| 44 | Hi-hat closed | 59 | Trill |
| 45 | Tom High | 60 | Woodblock |
| 46 | Hi-hat open | 61 | Bass drum Soft |
| 47 | Tom High | 62 | Bass drum Disco |
| 48 | Conga Low | 63 | "Hey" |
| 49 | Cymbal Ride | 64 | "Aha" |
| 50 | Conga High | | |

This is **not** a GM map — several notes are duplicated (41/43, 42/44, 45/47).
When playing back in a Drum Rack, make your own preset, not `GM Drums`.
The CX 5 plays a maximum of **8 instruments simultaneously** — dense patterns may drop hits
(a limitation of the hardware, not of the recording).

### 6.1 Verifying the mapping — `map-instruments.mjs`

The table above comes from the manual and is described as **an example**: it has duplicates
(41/43, 42/44, 45/47, 54/60), the names are mixed up in it (Bongo/Conga, Snare Rock/Disco),
and three instruments (`Bass drum Rock`, `Timpani`, `Synthedrum`) are missing entirely.
A reliable mapping is only provided by reading the MIDI OUT of the CX 5 itself.

The script guides you through all **27 sounds** and suggests which button to press:

```powershell
node map-instruments.mjs --checklist   # just the button cheat sheet, no MIDI
node map-instruments.mjs --list        # input ports
node map-instruments.mjs               # wizard: play a sound → save the note
node map-instruments.mjs --only 13,27  # quick crash / synthedrum test
```

On the CX 5, enable note transmission: `PAD/MIDI` (2) → `2ND FUNCT.` (3) up to
`TRANS INSTR MIDI` → `PAD/MIDI` (2) (`T` on the display). The TX channel doesn't matter.

The wizard prints the group and button for each instrument (the programming mask can be seen
in [programming.png](https://github.com/danielmroczek/wersi-cx5-manual/raw/main/docs/programming.png)), waits for `Note On`
and compares the result with the table from the manual:

- ✅ note matches the table,
- ⚠ a different note than in the manual (this is exactly the reason for running the script),
- ℹ an instrument outside the table (Timpani, Synthedrum, possibly Bass drum Rock).

If no note appears for a given sound (possible e.g. for the analog
Synthedrum), press `s` to skip the instrument.

The result goes to `instrument-map.json` and `instrument-map.md`. Interrupting with `q` saves
a partial measurement; `--start <1-27>` lets you resume from a chosen instrument, and
`--only <1-27>` tests only the indicated sounds (e.g. `--only 13,27`).
Timpani is treated separately: the script collects all 13 sounds and records their range.

A practical note: `MAN. RH.` (13) plays **only groups 1 and 2** — the upper row
15–22 is group 1, the lower row 27–34 is group 2. **Group 3 exists only in Program mode.**
The F-RH 1 (5) / F-RH 2 (6) buttons are rhythm banks, not instrument groups —
for groups you use 12/13, and only after entering Program.
Procedure: turn off `MAN. RH.` (13) if it is lit; turn off `F-RH 1` (5), `F-RH 2` (6)
and `CART` (7); select a free slot 15–22/27–34; `PROGRAM` (1) ×2 → time signature
(e.g. `18,18`) → `PGM/LEV` (14) → LED on.
Then `I. GR. 1` = 12, `I. GR. 2` = 13, and you select group 3 via
`2ND FUNCT.` (3) + `13` (label `I GR.3`) **or** by turning off both LEDs
`I. GR. 1` (12) and `I. GR. 2` (13). Finally `START/STOP` (35).
G3 on the buttons: 27 Bass Rock, 28 Trill, 29 Maracas, 30 Crash, 31 Claps,
32 Rimshot, 33 Cowbell hi, 34 Woodblock (the upper row 15–22 plays the same, louder).
Crash is easiest to check as a group 1 effect (`Effect Sel.` (12) + button 24), and
Synthedrum as a group 2 effect (`Effect Sel.` + button 26). `Hey`/`Aha` are also
group 2 effects (buttons 24/25). Timpani — `2ND FUNCT.` mode + `Timpani` (1).

### 6.2 Sending notes to the CX 5 — bypassing the button groups

Instead of selecting group 3 on the panel, you can send a note from the computer. The CX 5 must be
in **`REC INSTR MIDI`** mode (`R` on the display), and `MIDI RX CHAN` must match
the script's channel (default 16):

```powershell
node map-instruments.mjs --send 37,57          # 37 = Rimshot, 57 = Maracas
node map-instruments.mjs --send 36-64 --delay 900
node map-instruments.mjs --send 37 --channel 10
```

This is the best way to check the group 3 instruments (Rimshot, Maracas,
Claps, Woodblock...) when selecting the group on the panel is troublesome. The script prints
every note sent; you listen for which sound responds.

RX setting: `PAD/MIDI` (2) → `PROGRAM` (1) up to `MIDI RX CHAN` → select the channel
(e.g. 16) → `PAD/MIDI` (2). Receive mode: `PAD/MIDI` (2) → `2ND FUNCT.` (3) up to
`REC INSTR MIDI` → `PAD/MIDI` (2) (display `R`).

---

## 7. Troubleshooting

| Symptom | Cause / solution |
|---|---|
| No notes in the DAW | Wrong TX/RX channel; the CX 5 is not in `MSYT`; no clock |
| The CX 5 doesn't start | It isn't getting `Start (FA)` / clock; check `Sync` on the port output |
| Rhythms played at the wrong tempo | Tempomat enabled — turn it off (9) |
| Program Change doesn't change the rhythm | RX ≠ 15 or wrong mode; check `--pc-scan` |
| Everything shifted by a constant value | Interface latency — `Track Delay` / compensation |
| Dropped hits in dense patterns | The CX 5's limit of 8 simultaneous instruments |
| Timing "floats" | Recording while monitoring through a Drum Rack; turn off monitoring |
| The script doesn't ask about intro/break | No TTY (launched from a pipe / task) |

---

## 8. Archive structure

```
out/
├── 01-disco-1-intro.mid      # 2 bars of intro
├── 01-disco-1-main.mid       # 4 bars of pattern (A/B)
├── 01-disco-1-break.mid      # 2 bars of break
├── 01-disco-1-ending.mid     # 3 bars: break + auto-stop
├── 01-disco-1-intro.pat      # the same sections as a text grid
├── 02-disco-1-main.mid       # the same pattern in RH 2, different tempo
├── ...
└── 64-slow-waltz-ending.mid
```

Each file starts at the first hit. Pattern:
`<no.>-<name from the manual>-<section>.<mid|pat>`, where `<no.>` = position in the table (1–64).
The number distinguishes twin names (1 and 2 are both "Disco 1").

It is also worth keeping alongside:

- `audio/` — 8 audio tracks from the studio outputs (stems),
- `instrument-map.json` / `instrument-map.md` — the actual note mapping (section 6.1),
- `notes.md` — notes for the session: what didn't match up, which rhythms needed tempo correction.

---

## 9. Rhythm list (1–64)

Source: the appendix `Appendix Rhythm List and Default Tempos` in the manual.
`--rhythms N` takes the number from the first column. Tempos and time signatures are built into the script.

| # | Name (files) | Button | F-RH | SELECTOR | BPM | Meter |
|---|---|---|---|---|---|---|
| 1 | Disco 1 | 15 | 1 | off | 110 | 4/4 |
| 2 | Disco 1 | 15 | 2 | off | 140 | 4/4 |
| 3 | Disco 2 | 15 | 1 | on | 110 | 4/4 |
| 4 | Disco 2 | 15 | 2 | on | 140 | 4/4 |
| 5 | Disco 3 | 16 | 1 | off | 109 | 4/4 |
| 6 | Disco 3 | 16 | 2 | off | 126 | 4/4 |
| 7 | L-Disco | 16 | 1 | on | 110 | 4/4 |
| 8 | Disco 4 | 16 | 2 | on | 126 | 4/4 |
| 9 | Beat | 17 | 1 | off | 120 | 4/4 |
| 10 | Beat 1 | 17 | 2 | off | 117 | 4/4 |
| 11 | Funk | 17 | 1 | on | 110 | 4/4 |
| 12 | Beat 2 | 17 | 2 | on | 117 | 4/4 |
| 13 | Rock 1 | 18 | 1 | off | 110 | 4/4 |
| 14 | Funk 1 | 18 | 2 | off | 104 | 4/4 |
| 15 | Rock 2 | 18 | 1 | on | 110 | 4/4 |
| 16 | Disco Samba | 18 | 2 | on | 120 | 4/4 |
| 17 | Reggae 1 | 19 | 1 | off | 90 | 4/4 |
| 18 | Disco Reggae | 19 | 2 | off | 174 | 4/4 |
| 19 | Reggae 2 | 19 | 1 | on | 90 | 4/4 |
| 20 | Disco Funk | 19 | 2 | on | 143 | 4/4 |
| 21 | Twist 1 | 20 | 1 | off | 106 | 4/4 |
| 22 | Twist 1 | 20 | 2 | off | 175 | 4/4 |
| 23 | Twist 2 | 20 | 1 | on | 106 | 4/4 |
| 24 | Twist 2 | 20 | 2 | on | 175 | 4/4 |
| 25 | Tango | 21 | 1 | off | 122 | 4/4 |
| 26 | Tango | 21 | 2 | off | 125 | 4/4 |
| 27 | 6/8 March | 21 | 1 | on | 133 | 3/4* |
| 28 | German March | 21 | 2 | on | 130 | 4/4 |
| 29 | March 1 | 22 | 1 | off | 118 | 4/4 |
| 30 | Polka | 22 | 2 | off | 122 | 4/4 |
| 31 | March 2 | 22 | 1 | on | 118 | 4/4 |
| 32 | Western March | 22 | 2 | on | 138 | 4/4 |
| 33 | Rumba | 27 | 1 | off | 123 | 4/4 |
| 34 | Paso Doble | 27 | 2 | off | 126 | 4/4 |
| 35 | Bosanova | 27 | 1 | on | 143 | 4/4 |
| 36 | Bosanova | 27 | 2 | on | 169 | 4/4 |
| 37 | Calypso | 28 | 1 | off | 126 | 4/4 |
| 38 | Dixie 1 | 28 | 2 | off | 109 | 4/4 |
| 39 | Bajon | 28 | 1 | on | 125 | 4/4 |
| 40 | Dixie 2 | 28 | 2 | on | 109 | 4/4 |
| 41 | Cha Cha | 29 | 1 | off | 121 | 4/4 |
| 42 | Cha Cha | 29 | 2 | off | 120 | 4/4 |
| 43 | Beguine | 29 | 1 | on | 120 | 4/4 |
| 44 | Beguine | 29 | 2 | on | 120 | 4/4 |
| 45 | Samba | 30 | 1 | off | 122 | 4/4 |
| 46 | Samba | 30 | 2 | off | 132 | 4/4 |
| 47 | Mambo | 30 | 1 | on | 122 | 4/4 |
| 48 | Limbo | 30 | 2 | on | 133 | 4/4 |
| 49 | Slow Rock | 31 | 1 | off | 78 | 4/4 |
| 50 | Slow Rock | 31 | 2 | off | 69 | 4/4 |
| 51 | Ballad | 31 | 1 | on | 78 | 4/4 |
| 52 | 5/4 | 31 | 2 | on | 168 | 5/4 |
| 53 | Rock'n'R | 32 | 1 | off | 104 | 4/4 |
| 54 | Rock'n'R | 32 | 2 | off | 94 | 4/4 |
| 55 | Shuffle | 32 | 1 | on | 105 | 4/4 |
| 56 | Shuffle | 32 | 2 | on | 94 | 4/4 |
| 57 | Swing | 33 | 1 | off | 98 | 4/4 |
| 58 | Swing | 33 | 2 | off | 97 | 4/4 |
| 59 | Foxtrot | 33 | 1 | on | 100 | 4/4 |
| 60 | Foxtrot | 33 | 2 | on | 96 | 4/4 |
| 61 | Waltz | 34 | 1 | off | 148 | 3/4* |
| 62 | Waltz | 34 | 2 | off | 189 | 3/4* |
| 63 | Jazz Waltz | 34 | 1 | on | 147 | 3/4* |
| 64 | Slow Waltz | 34 | 2 | on | 97 | 3/4* |

`*` time signature inferred (the appendix does not give it directly): waltzes as 3/4, `6/8 March` as
3 quarter notes = 12 steps, consistent with the 6/8 programming example from the manual.

A note about RH 2: these are separate variants of the same button, often at a completely different tempo
(e.g. 1 = 110 BPM, 2 = 140 BPM). That's why the tempo is computed per rhythm, not once per session.

---

## 10. Order of operations (checklist)

- [ ] Focusrite DINs connected both ways
- [ ] CX 5: RX = 15, TX = 16, `MSYT` mode
- [ ] Pitch OFF (the Tempomat may stay — we play from the computer's clock anyway)
- [ ] `--probe` — note mapping verification
- [ ] `map-instruments.mjs` — the actual mapping (section 6.1)
- [ ] Capture in batches of 8–16 rhythms, with breaks for listening
- [ ] Backup: audio stems + `notes.md`
