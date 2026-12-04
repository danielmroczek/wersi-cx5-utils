# WERSI Drum Composer CX 5 → archiwum MIDI

Kompletna procedura zgrania **wszystkich fabrycznych rytmów** z WERSI Drum Composer CX 5 do plików `.mid`:
pattern główny, intro, break i zakończenie.

Dokumentacja sprzętu: [manual.md](https://github.com/danielmroczek/wersi-cx5-manual/raw/main/docs/manual.md)

---

## 1. Co jest możliwe, a co nie

**Nie da się** zgrać rytmów „plikowo”. CX 5 nie ma bulk dumpu, SysEx ani złącza dyskowego —
jedynymi wyjściami danych są kaseta, kartridż RAM i **MIDI OUT**. Kartridż czyta tylko sam CX 5,
więc jedyna droga do komputera to **nagranie real-time z MIDI OUT**.

| Chcesz | Da się? | Jak |
|---|---|---|
| Patterny perkusyjne jako MIDI (nuty + velocity + timing) | ✅ | nagranie z MIDI OUT |
| Intro / break / zakończenie jako osobne frazy | ✅ | wywołane z panelu w trakcie nagrania |
| Sterowanie wyborem rytmu z komputera | ✅ | Program Change, kanał 15 |
| Brzmienia (sample) | ⚠️ tylko audio | nagraj równolegle 8 wyjść studyjnych |
| Oryginalne tempo (Tempomat) każdego rytmu | ⚠️ | w nazwie pliku / markerze, nie w danych |
| Programowanie rytmów (edycja) | ❌ | brak dostępu do pamięci |

### Uwaga o „końcówkach”
CX 5 **nie ma osobnego patternu ending**. Każdy rytm składa się z:

- dwóch naprzemiennych taktów (A / B) — to jest pattern główny,
- **intro** (1 takt, przed patternem),
- **break / fill** (przycisk `INTRO/BREAK` #23).

Zakończenie uzyskujesz funkcją **Break Ending** (software V2.2): w trakcie gry naciśnij
`2ND FUNCTION` — CX 5 zagra break od następnego taktu i sam się zatrzyma. To właśnie nagrywamy
jako „ending”. W starszym sofcie ending = break + ręczny STOP.

---

## 2. Połączenia

```mermaid
flowchart LR
    subgraph PC["Komputer (Windows)"]
        AB["Ableton Live<br/>lub capture-rhythms.mjs"]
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

- **Focusrite MIDI OUT → CX 5 MIDI IN** — zegar + wybór rytmu (Program Change).
- **CX 5 MIDI OUT → Focusrite MIDI IN** — nuty perkusji.
- Kable DIN 5-pin, maks. ~15 m. Jeśli Twój Focusrite nie ma DIN-ów (np. Scarlett 2i2),
  potrzebny jest tani interfejs USB-MIDI (np. M-Audio Uno).
- Równolegle warto podłączyć **wyjścia studyjne 1–8 CX 5** do wejść liniowych interfejsu —
  dostaniesz audio-stems jako backup i materiał do samplowania.

---

## 3. Konfiguracja CX 5 (raz, przed sesją)

### 3.1 Kanały MIDI

1. `PAD/MIDI` (2) — LED mruga.
2. `PROGRAM` (1) kilkukrotnie, aż pojawi się `MIDI RX CHAN`.
3. Przyciskami `15–22` / `27–34` ustaw **RX = 15** (15 = kanał, na którym CX 5 słucha
   Program Change do wyboru rytmu).
4. `PROGRAM` (1) ponownie → `MIDI TX CHAN`, ustaw **TX = 16** (fabrycznie CX 5 nadaje na kanale 16).
5. `PAD/MIDI` — LED gaśnie, ustawienia zapisane.

### 3.2 Tryb transmisji + synchronizacji

1. `PAD/MIDI` (2) — LED mruga.
2. `2ND FUNCT.` (3) **trzykrotnie**, aż pojawi się `SM + TR Instr. MIDI`.
3. `PAD/MIDI` — LED gaśnie.

Na wyświetlaczu pojawi się **`MSYT`**. To tryb, którego używamy — szczegóły w sekcji 4.

### 3.3 Pozostałe ustawienia

- **Tempomat (9) — WYŁĄCZ.** Chcesz, by wszystkie rytmy szły w jednym, stałym tempie
  (np. 120 BPM) — wtedy klipy są równo na siatce, a różnice tempa odtworzysz później.
- **Speed** — ustaw na sztywno, nie ruszaj w trakcie sesji (Tempomat off = tempo z suwaka).
- **Pitch (8) — WYŁĄCZ.** Aktywny pitch fałszuje brzmienie hi-hatu i talerzy.
- **Selector (4), F-RH 1 (5), F-RH 2 (6)** — fabryka to 64 rytmy:
  16 przycisków × 2 grupy (F-RH 1 / F-RH 2) × 2 pozycje selektora.

---

## 4. Tryby MIDI — sterowanie i odsłuch jednocześnie

CX 5 ma **jeden aktywny tryb MIDI naraz**. Tryby wybiera się w menu
`PAD/MIDI` → `2ND FUNCT.` (krążenie po liście) → `PAD/MIDI`:

| Wpis w menu | Symbol | Odbiór zegara | Nadawanie nut | Odbiór nut |
|---|---|---|---|---|
| `TRANSM SYNC MIDI` | `SM` | — | — (tylko zegar) | — |
| `REC SYNC MIDI` | `MSY` | ✅ | — | — |
| `SM + TR Instr. MIDI` | `MSYT` | ✅ | ✅ | — |
| `TRANS INSTR MIDI` | `T` | — | ✅ | — |
| `REC INSTR MIDI` | `R` | — | — | ✅ |
| `TR + REC INST MIDI` | `RT` | — | ✅ | ✅ |
| `MIDI THROUGH` | `TU` | — | ✅ (przekazywanie) | ✅ |

### 4.1 Czy jest tryb „skrypt steruje i jednocześnie dostaje MIDI”? 

**Tak — `SM + TR Instr. MIDI` (na wyświetlaczu `MSYT`).** To dokładnie ten tryb:

- odbiera **Clock / Start / Stop** (F8 / FA / FC) — komputer jest masterem tempa i transportu,
- wysyła **wszystkie zdarzenia perkusyjne** (nuta + velocity) na MIDI OUT,
- w tym samym momencie przyjmuje **Program Change na kanale 15** do wyboru rytmu.

Potwierdzenie w instrukcji (rozdz. „Computer Controls CX 5 and Receives Instruments”):
*„The CX 5 starts and sends all percussion MIDI events to the sequencer.”* — przy połączeniu
w obie strony i włączonym clocku z komputera.

### 4.2 Program Change — co jest udokumentowane

Format (rozdz. 9.7):

```
CE 00xxxxxx      ; Program Change, kanał 15, kody 0–63
```

| Kod | Efekt |
|---|---|
| `0–15` | rytmy 1–16 (górna warstwa, F-RH 1) |
| `16–31` | to samo + `SELECTOR` → rytmy 17–32 |
| `32–63` | **nieudokumentowane** |

Instrukcja podaje jako wymóg tryb „Rec. Sync. MIDI”. `MSYT` zawiera odbiór synchronizacji,
więc PC **powinno** działać — ale nie jest to napisane wprost. To 2 minuty testu.

### 4.3 Break / intro przez MIDI — realna dziura

Instrukcja obiecuje: *„You can control rhythm selection and **Intro/Break** from an external
instrument”*, po czym opisuje **wyłącznie** format wyboru rytmu. Kody `32–63` są nieopisane
i to jedyna szansa, że siedzi tam intro/break (alternatywnie: rytmy F-RH 2).

Jeśli break nie da się wywołać przez MIDI, zostają dwie drogi:

- **Ręcznie na cue** — tak działa skrypt (`[BREAK] Enter = start; stuknij INTRO/BREAK`).
- **Wejście footswitcha** (15-pin, dodane w V2.0): jeden przełącznik = Start/Stop,
  drugi = Intro/Break. Da się zwarć przekaźnikiem sterowanym z MIDI — jedyny w pełni
  deterministyczny sposób automatyzacji breaku.

> **Wybór rytmu przez MIDI nie działa w `MSYT`** (patrz 4.5 — sprawdzone na sprzęcie).
> Dlatego domyślnie używaj `--manual-select` (rytm klikasz na panelu, skrypt tylko nagrywa),
> a jeśli chcesz zautomatyzować też intro/break/ending — **sekcja 6**, sekwencer CX 5.

### 4.4 Protokół testu (5 minut, przed właściwą sesją)

1. `MSYT`, RX = 15, TX = 16.
2. Live jako master (`Sync` ON na wyjściu portu) → `Play`. CX 5 startuje i **wraca** sygnał nut
   → dwukierunkowość potwierdzona.
3. Wyślij PC `0…15` **w trakcie gry** — czy rytm się przełącza?
4. Wyślij PC `32…63` — zanotuj reakcję (zmiana grupy? break? nic?).
5. Powtórz 3–4 przy **zatrzymanym** CX 5 — może działać inaczej.

Automatycznie: `node capture-rhythms.mjs --pc-scan` przeleci wszystkie 64 kody i wypisze
podpis każdego (zestaw nut + liczba uderzeń). Kody o identycznym podpisie = ten sam rytm.
Nazwy i tak musisz odczytać z wyświetlacza — skrypt go nie widzi.

### 4.5 Wynik testu na sprzęcie (2026-11-21)

Sprawdzone na podłączonym CX 5, tryb `MSYT`:

**Co działa:** CX 5 startuje na `FA` + `F8` z komputera i nadaje nuty na MIDI OUT.
Nuty wychodzą na **kanale 16** (`0x9F`), nie 10 — mapowanie w DAW ustaw na 16 albo `All`.
Dwukierunkowość potwierdzona, nagranie do `.mid` działa.

**Co nie działa:** przełączanie rytmów Program Change'em.

| Test | Wynik |
|---|---|
| PC `0–7` na kanale 15 (`0xCE`, wg instrukcji) | brak zmiany rytmu |
| PC `0–7` na kanale 16 (`0xCF`) | brak zmiany rytmu |
| PC `0` na wszystkich 16 kanałach | brak powtarzalnej zmiany |
| **kontrola:** 8 przebiegów bez żadnego PC | za każdym razem identyczny pattern `38,42,46,62` |

Metoda: 8 s (4 takty @ 120 BPM) na pomiar, porównywany zestaw nut. Kontrola bez PC dała
8/8 identycznych wyników, więc pomiar jest wiarygodny — a żaden kod PC nie zmienił zestawu nut.

Jeden przebieg w trakcie testu pokazał inny rhythm (`38,42,46,48,49,50,52,54,57,62`),
ale nie udało się go powtórzyć — najprawdopodobniej przypadkowa zmiana na panelu, nie efekt PC.

**Wniosek:** w trybie `MSYT` wybór rytmu przez Program Change **nie działa** na tej sztuce.
Instrukcja wymaga do PC trybu „Rec. Sync. MIDI” (`MSY`), który nie nadaje nut — czyli nie da
się mieć obu naraz. Zostają dwie drogi:

- **Ręczny wybór rytmu na panelu** + `--manual-select` (skrypt tylko nagrywa) — sekcja 7.
- **Sekwencer CX 5** — sekcja 6, jeśli chcesz zautomatyzować też intro/break/ending.

Do sprawdzenia przy okazji: czy PC działa w trybie `MSY` (bez nadawania nut) — to by
potwierdziło, że blokadą jest tryb, a nie kanał. Test: przełącz na `REC SYNC MIDI`, wyślij
PC `0`…`7`, obserwuj nazwę rytmu na wyświetlaczu.

---

## 5. Wariant A — Ableton Live, ręcznie

Zalecany na start, żeby **poznać mapowanie nut i zweryfikować Program Change**.

### 5.1 Ustawienia MIDI w Live

`Preferences → Link / Tempo / MIDI`:

| Port | Track | Remote | Sync |
|---|---|---|---|
| Focusrite **Input** | On | On | *(On tylko gdy CX 5 ma być masterem)* |
| Focusrite **Output** | On | On | **On** |

- **Sync** na wyjściu = Live wysyła zegar. Przy `Sync` na wejściu Live czeka na zegar z CX 5.
- Live jako master: nie włączaj `Sync` na wejściu, nie klikaj `EXT`.
- CX 5 jako master (`TRANSM SYNC MIDI`): włącz `Sync` na wejściu i kliknij **EXT**
  obok tempa — Live ruszy dopiero po starcie CX 5.

### 5.2 Ścieżka nagraniowa

1. Ścieżka MIDI: `MIDI From` = Focusrite MIDI In, `Channel` = 16 (kanał TX z CX 5).
2. `Monitor` = **In**, uzbrój ścieżkę.
3. **Record Quantization = None** — inaczej zniszczysz groove.
4. Na ścieżkę wrzuć `Drum Rack` z próbkami — od razu słyszysz, co leci.

### 5.3 Zrzut jednego rytmu

1. Wybierz rytm na CX 5 (przycisk + `SELECTOR` / `F-RH 1` / `F-RH 2`).
2. Tempo suwakiem `Speed`, np. 120 BPM — i nie ruszaj do końca sesji.
3. **Intro:** przy zatrzymanym rytmie naciśnij `INTRO/BREAK` (23) → w Live `Record` + `Play`
   → intro zagra 1 takt, potem wejdzie pattern. Nagraj 4 takty.
4. **Pattern główny:** `Stop`, potem `Record` + `Play` (bez intra), nagraj 4 takty
   (pattern to 2 takty A/B — 4 takty to dwie pewne pętle).
5. **Break:** nagrywaj, a w trakcie 1. taktu **krótko** stuknij `INTRO/BREAK` — break wejdzie
   od następnego taktu. Nagraj 3 takty.
6. **Ending (V2.2):** nagrywaj i w 1. takcie naciśnij `2ND FUNCTION` — CX 5 zagra break
   i sam stanie. Nagraj do momentu stopu.
7. Zatrzymaj nagrywanie. Kolejny rytm = nowy slot w Session View.

### 5.4 Eksport do `.mid`

1. Zaznacz klip w Session/Arrangement.
2. `File → Export MIDI Clip` (albo przeciągnij klip do folderu w przeglądarce).
3. Nazwij plik jak w instrukcji: `05-disco-3.mid` (numer z tabeli + nazwa rytmu).

**Latencja:** przy odsłuchu z Drum Racka włącz `Reduced Latency When Monitoring`
albo koryguj `Track Delay`. Nagrywając bez odsłuchu timing jest czystszy.

---

## 6. Wariant B — sekwencer CX 5 (plan awaryjny)

Scenariusz zapasowy, w którym **komputer nic nie wysyła** — tylko nagrywa.
Całą robotę wykonuje sekwencer CX 5. Używaj, gdy Program Change nie przełącza rytmów
w trakcie gry albo nie pokrywa F-RH 2.

Dla każdego rytmu budujesz na panelu 8-taktową sekwencję:

| Takty | Zawartość |
|---|---|
| 1–2 | INTRO ×2 |
| 3–4 | MAIN ×2 |
| 5–6 | BREAK ×2 |
| 7–8 | ENDING ×2 (break + auto-stop) |

Potem odtwarzasz ją raz i nagrywasz. Podział na sekcje jest trywialny — cięcia co 2 takty.

**Warunek wstępny:** sekwencer kompiluje się z rytmów **programowalnych (RAM)**, nie wprost
z fabrycznych. Dlatego najpierw kopiujesz rytm fabryczny do slotu RAM funkcją `COPIER`.
To jedyny powód, dla którego ten wariant ma dodatkowy krok.

### 6.1 Przygotowanie CX 5 (raz)

1. Tryb MIDI: `PAD/MIDI` (2) → `2ND FUNCT.` (3) do `TRANS INSTR MIDI` → `PAD/MIDI`.
   Wyświetlacz pokaże `T`. CX 5 gra na **własnym zegarze** i wysyła nuty — komputer nie musi
   nic wysyłać. (Nie używamy `MSYT`, bo tam CX 5 czeka na zegar z komputera.)
2. **Tempomat (9)** — świadoma decyzja:
   - **OFF** → wszystkie rytmy w jednym tempie z suwaka `Speed`. Zalecane: sekcje po 2 takty
     zawsze tej samej długości, klipy równe.
   - **ON** → każdy rytm w swoim „idealnym” tempie (oryginalne brzmienie), ale każdy plik
     ma inne tempo — zapisuj je w `notes.md`.
3. **Pitch (8)** — OFF.

### 6.2 Krok 1 — skopiuj rytm fabryczny do RAM

Raz na rytm. Slot docelowy: przycisk **15** (stały, żeby sekwencja zawsze wskazywała to samo miejsce).

1. Upewnij się, że `CART` (7) jest **zgaszony**.
2. Wybierz grupę fabryczną: `F-RH 1` (5) — górne nazwy, albo `F-RH 2` (6) — dolne.
3. Wybierz rytm przyciskiem `15–22` / `27–34`. Jeśli rytm jest z dolnej warstwy — włącz
   `SELECTOR` (4).
4. `2ND FUNCT.` (3) — LED mruga.
5. `COPIER` (12) — wyświetlacz pokaże `Copy Rhythms`.
6. Naciśnij przycisk **15** (miejsce docelowe w RAM). Upewnij się, że `F-RH 1` (5),
   `F-RH 2` (6) i `CART` (7) są zgaszone — inaczej trafisz w złą grupę.

Rytm, wraz z intro i breakiem, siedzi teraz w slocie 15. Poprzednia zawartość slotu zostaje skasowana.

### 6.3 Krok 2 — zaprogramuj sekwencję 8 taktów

**To robisz tylko raz** — patrz 6.6, podmiana rytmu nie musi kasować sekwencji.

1. Wyjdź z grup fabrycznych: `F-RH 1` (5) i `F-RH 2` (6) zgaszone, `CART` (7) zgaszony,
   `SELECTOR` (4) zgaszony. Jesteś w RAM.
2. `SEQUENCER` (10) — LED świeci.
3. `PROGRAM` (1) **dwa razy** — wyświetlacz pokaże `Bar 0`.
4. Wybierz przycisk **15** i naciśnij `START/STOP` (35) — sekwencer startuje w trybie
   programowania i liczy takty.
5. **INTRO (2 takty):** naciśnij `INTRO/BREAK` (23), potem `SEQUENCER` (10) **dwa razy** —
   licznik pokaże 2 takty.
6. **MAIN (2 takty):** `SEQUENCER` (10) **dwa razy**.
7. **BREAK (2 takty):** stuknij `INTRO/BREAK` (23), potem `SEQUENCER` (10) **dwa razy**.
8. **ENDING (2 takty):** stuknij `INTRO/BREAK` (23), potem `SEQUENCER` (10) **dwa razy**.
9. Zakończ nagrywanie sekwencji: `START/STOP` (35) — stop.
10. Ustaw **play-once**: przy zatrzymanym rytmie naciśnij `PROGRAM` (1). Sekwencja zagra raz
    i sama się zatrzyma (bez tego zapętli się w nieskończoność).
11. Wyjdź z trybu programowania: `SEQUENCER` (10) — LED gaśnie.

Jeśli krok 5 nie złapie intra (sekwencja zapisze pattern zamiast intra), zrób tak: zatrzymaj
`START/STOP`, naciśnij `INTRO/BREAK` **przy zatrzymanym** rytmie, startuj `START/STOP`,
a potem `SEQUENCER` ×2.

### 6.4 Krok 3 — odtworzenie i nagranie

1. Ableton: ścieżka MIDI, `MIDI From` = Focusrite MIDI In, kanał = 16 (TX z CX 5),
   `Monitor` = **In**, `Record Quantization` = **None**, uzbrój ścieżkę.
2. W Live: `Record`.
3. Na CX 5: przycisk **15** → `SEQUENCER` (10) → `START/STOP` (35).
4. Sekwencja zagra 8 taktów i zatrzyma się sama (play-once).
5. W Live: `Stop`.

8 taktów × 4/4 przy 120 BPM = 16 s na rytm.

### 6.5 Krok 4 — cięcie na sekcje

Całość ląduje w jednym klipie, granice co 2 takty:

| Takty | Sekcja |
|---|---|
| 1–2 | INTRO |
| 3–4 | MAIN |
| 5–6 | BREAK |
| 7–8 | ENDING |

W Live: ustaw pętlę na 2 takty i kopiuj do slotów, albo `Split` (`Ctrl+E`) na granicach taktów
i eksportuj każdą część osobno (`01_intro.mid`, `01_main.mid`, …).

### 6.6 Krok 5 — kolejny rytm

**Wariant szybki (sprawdź najpierw):** sekwencja wskazuje slot 15, więc wystarczy podmienić
w nim rytm — powtórz tylko krok 6.2 (`COPIER` → **15**). Sekwencja zostaje i od razu gra nowy
rytm. Około 6 kliknięć na rytm.

**Wariant pewny (gdy szybki nie działa):** po `COPIER` wyczyść sekwencję i zaprogramuj od nowa:

1. Przycisk **15**, `SEQUENCER` (10), `PROGRAM` (1) ×2.
2. Wyczyść: przycisk **12** (`EFFECT SEL / COPIER` w trybie programowania sekwencji pełni rolę
   „clear sequence”) — wyświetlacz wraca do `Bar 0`.
3. Powtórz kroki 6.3.5–6.3.11.

Około 40 kliknięć na rytm.

### 6.7 Co trzeba potwierdzić na sprzęcie

- Czy `SEQUENCER` faktycznie łapie stan `INTRO/BREAK` per takt (instrukcja mówi tylko
  *„activate Intro/Break to insert fills”*).
- Czy sekwencja trzyma **referencję** do slotu 15 (wariant szybki z 6.6), czy kopiuje dane
  rytmu w momencie programowania.
- Czy `TRANS INSTR MIDI` (`T`) wysyła również zegar (`F8`). Jeśli tak, można dodatkowo
  zsynchronizować Live w trybie EXT i mieć idealnie wyrównane takty — sprawdź monitorem MIDI.
- „ENDING” jest tu umowne: break + auto-stop. CX 5 nie ma osobnego patternu zakończenia.

### 6.8 Bilans wariantów

| | Wariant B (sekwencer) | Wariant C (skrypt) |
|---|---|---|
| Sterowanie z komputera | ❌ | ✅ |
| Odporność na brak reakcji na Program Change | ✅ | ❌ |
| Praca na rytm | ~6 lub ~40 kliknięć | 3 pytania |
| Główne ryzyko | nieznane zachowanie sekwencera | PC / timing |

---

## 7. Wariant C — skrypt Node (`capture-rhythms.mjs`)

Automat: sam wysyła zegar, wybiera rytmy Program Change'em, nagrywa i zapisuje `.mid`
z markerami `INTRO / MAIN / BREAK / ENDING`. Intro, break i ending nadal wymagają
**naciśnięcia przycisku na panelu** — skrypt podpowiada kiedy.

**Wymagania:** Node **26+** (używa `import.meta.main`, `Map.groupBy`, top-level await).

### 7.1 Instalacja

```powershell
npm install
```

Jedyna zależność: [`@julusian/midi`](https://www.npmjs.com/package/@julusian/midi)
(bindings do RtMidi, prebuildy dla Windows — bez kompilatora).

### 7.2 Porty

```powershell
node capture-rhythms.mjs --list
```

Jeśli w systemie jest jeden „prawdziwy” port MIDI (np. `Focusrite USB MIDI`), skrypt wybiera
go sam (pomija `Microsoft GS Wavetable Synth`). Inaczej wskaż ręcznie `--in` / `--out-port`.

### 7.3 Kalibracja (OBOWIĄZKOWO najpierw)

```powershell
node capture-rhythms.mjs --probe --rhythms 1 --manual-select
node capture-rhythms.mjs --pc-scan --rhythms 1
```

`--probe` nagrywa 2 takty i wypisuje `nuta → liczba uderzeń`. Porównaj z tabelą z sekcji 8.
Jeśli numery się nie zgadzają — CX 5 ma inny offset zależny od wersji softu; surowe numery
zostają w plikach, więc nic nie tracisz, tylko poprawiasz preset w Drum Racku.

`--pc-scan` przechodzi kody `0–63` i pokazuje, co który wywołuje (sekcja 4.4).

### 7.4 Tempo i numeracja rytmów

**Numer w `--rhythms` to pozycja w tabeli z dodatku do instrukcji**
(`Appendix Rhythm List and Default Tempos`) — od `1` (Disco 1, RH 1) do `64` (Slow Waltz, RH 2).
Skrypt zna całą tabelę: nazwę, przycisk, grupę F-RH, stan SELECTOR-a, **fabryczne tempo**
i metrum.

**Domyślnie nagrywa w tempie fabrycznym.** Dla rytmu 5 (`Disco 3`) zegar idzie w 109 BPM,
a `109` ląduje w nagłówku `.mid`. Nie musisz nic ustawiać — `--bpm` służy tylko do wymuszenia
innego tempa:

```powershell
node capture-rhythms.mjs --rhythms 5 --manual-select              # 109 BPM (fabryczne)
node capture-rhythms.mjs --rhythms 5 --manual-select --bpm 96      # wymuszone 96 BPM
```

Dlaczego to działa: w trybie `MSYT` CX 5 **słucha zegara z komputera** (suwak `Speed` jest
nieaktywny), więc wysłanie zegara w tempie fabrycznym odtwarza oryginalną prędkość rytmu.

Metrum też jest brane z tabeli: `6/8 March` (nr 27) idzie jako 3 ćwierćnuty na takt
(12 kroków, jak w instrukcji), `5/4` (nr 52) jako 5, walce (nr 61–64) jako 3.
Wymuszenie: `--beats-per-bar`.

**Metrum jest też automatycznie wykrywane z loopu nagrania.** Gdy cięcie jest włączone, skrypt
sam wyprowadza metrum (3/4, 4/4, 5/4 — zbiór konfigurowalny w CX 5) na podstawie tego, jak dobrze
pattern rozkłada się na powtarzające się całe takty, i loguje nadpisanie, jeśli różni się od tabeli.
`--beats-per-bar` nadal ma pierwszeństwo przed tabelą i wykrywaniem.

Uwagi:

- Tempa w tabeli pochodzą z dodatku do instrukcji. Jeśli Twoja sztuka ma inny soft, zweryfikuj
  je Tempomatem (9) i popraw w `FACTORY_RHYTHMS` w skrypcie.
- Metrum walców (3/4) jest **wywnioskowane** z nazwy — dodatek nie podaje metrum wprost.
- Zakres tempa CX 5 to ok. **20–233 BPM**.

### 7.5 Zrzut jednego rytmu (wszystkie sekcje)

`--sections` domyślnie zawiera wszystkie cztery sekcje, a `--split` jest **włączony domyślnie**,
więc wystarczy podać numer rytmu:

```powershell
node capture-rhythms.mjs --rhythms 5 --manual-select --pat --out out
```

Skrypt **wypisuje instrukcję panelową** dla danego rytmu:

```
=== Rytm 5: Disco 3 ===
Panel   : przycisk 16 (DISCO 3 / L-DISCO)
Grupa   : F-RH 1 - nacisnij 5
SELECTOR: wylaczony (4) - gorna nazwa na przycisku
Tempo   : 109 BPM (fabryczne, Tempomat 9)
Metrum  : 4/4
```

Przebieg (jedno wywołanie, cztery nagrania):

| Krok | Co robi skrypt | Co robisz Ty |
|---|---|---|
| 1 | podaje przepis na rytm | ustawiasz **rytm 5** wg instrukcji, Enter |
| 2 | nagrywa 3 takty intra | przy **zatrzymanym** rytmie naciskasz `INTRO/BREAK` — nagranie rusza samo po pierwszej nucie |
| 3 | nagrywa 4 takty patternu | nic |
| 4 | nagrywa 3 takty breaku | po starcie w 1. takcie stukasz `INTRO/BREAK` |
| 5 | nagrywa 4 takty zakończenia | po starcie w 1. takcie naciskasz `2ND FUNCTION` |

Po każdej sekcji (gdy `--retry`, domyślnie włączone) skrypt pyta:

```
  [INTRO] Nagrano (42 zdarzeń). Enter = OK, R = powtórz, S = zakończ mijając ten fragment?
```

Odpowiedź czytana jest **z pojedynczego klawisza** — wciskasz klawisz, bez Entera. Prompty
tylko potwierdzające (start sekcji, wybór rytmu) też przechodzą po dowolnym klawiszu.

- **Enter** — akceptujesz nagranie i skrypt przechodzi do następnej sekcji.
- **R** — coś Ci siadło (np. źle stuknąłeś przycisk) → skrypt **ponownie nagrywa ten sam
  fragment**. Możesz powtarzać dowolną liczbę razy.
- **S** — pomiń ten fragment (nie zapisze się do pliku).

To pozwala szybko poprawić pojedynczy segment bez przerywania całego przebiegu. Wyłącz
pytania przez `--no-retry`.

Wynik — **osobny plik na każdą sekcję, nazwany jak w instrukcji**:

```
out/05-disco-3-intro.mid      out/05-disco-3-intro.pat
out/05-disco-3-main.mid       out/05-disco-3-main.pat
out/05-disco-3-break.mid      out/05-disco-3-break.pat
out/05-disco-3-ending.mid     out/05-disco-3-ending.pat
```

**Znormalizowane MIDI.** Domyślnie skrypt zapisuje obok raw kopię znormalizowaną każdego
pliku MIDI, z `-norm` w nazwie (`05-disco-3-main.norm.mid`). To to samo nagranie, ale:
- instrumenty są tłumaczone na **mapę General MIDI** (`GM_DRUM_NOTES`), więc różne warianty
  bębna basowego lądują na 36, werbla na 38, Synthe Low na niskim tomie itd.;
- zarówno **początek, jak i koniec nuty są wyrównane do siatki 1/16**, więc plik gra równo
  na siatce i czysto się zapętla;
- **oryginalne velocity zostaje zachowane**.

Dostajesz gotowy do użycia utwór, który wchodzi prosto do drum racka. Wyłącz przez
`--no-norm`. Surowe numery i timing pozostają w plikach `-main.mid` (bez sufiksu).

Wzór nazwy: `<nr>-<nazwa z instrukcji>-<sekcja>`. Spacje i znaki specjalne → `-`, małe litery:
`Rock'n'R` → `rock-n-r`, `6/8 March` → `6-8-march`. Numer na początku rozróżnia bliźniacze
nazwy (nr 1 i 2 to oba „Disco 1”, w RH 1 i RH 2).

Każdy plik zawiera **tylko własną treść sekcji**. Okna nagrania są celowo dłuższe, więc
skrypt wycina z nich to, co CX 5 zdążył zagrać „obok”:

| Sekcja | Co wpada w okno nagrania | Co zostaje |
|---|---|---|
| intro | intro + początek MAIN | samo intro |
| main | pattern A/B nagrany 2+ razy | jedno powtórzenie patternu |
| break | MAIN + fill + powrót do MAIN | sam fill |
| ending | MAIN + fill + cisza po auto-stopie | sam fill |

Rozpoznawanie działa na granicach taktów: takt zgodny z patternem głównym (`MAIN` z tego
samego przebiegu) oraz takt pusty są odrzucane. Dzięki temu każdy plik jest czystą pętlą
swojej sekcji. Skrypt wypisuje, co uciął:

```
  MAIN: 4 takty -> 2 takty (najkrótsza pętla)
  INTRO: 3 takty -> 1 takt (z końca: 1 × MAIN)
  BREAK: 3 takty -> 1 takt (faza +4 kroków, z początku: 1 × MAIN, z końca: 1 × MAIN)
  ENDING: 4 takty -> 1 takt (faza +4 kroków, z początku: 1 × MAIN)
```

**Najkrótsza pętla.** Skrypt porównuje kolejne takty ze sobą (`takt k` z `takt k − p`) i
wybiera najmniejsze `p`, które powtarza się w całym nagraniu. Jednostką jest zawsze całe takty,
więc pętla nigdy nie schodzi poniżej jednego taktu (16 kroków w 4/4). Disco 3 → 1 takt,
L-Disco → 2 takty. Reguła działa w każdej sekcji: jeśli fill nagrał się dwa razy, zostaje jedna
kopia. Potrzebne są co najmniej dwa powtórzenia — pojedyncze nagranie zostaje bez zmian.

CX 5 gra przy starcie **bar przejściowy** (roll/pickup), który nie jest częścią pętli, ale potrafi
wypaść na początku nagrania MAIN. Skrypt go pomija: najpierw szuka okresu w ciągu faktycznie
powtarzanych taktów, a dopiero potem ucina resztę. W logu widać to jako `z początku: 1 takt
przejście`.

**Intro bez Enteru.** W trybie `SM + TR Instr. MIDI` naciśnięcie `INTRO/BREAK` przy zatrzymanym
rytmie wysyła od razu nuty pierwszego uderzenia (stopa + reszta), a kolejne czekają na zegar
MIDI. Dlatego przy `intro` skrypt nie czeka na Enter, tylko **słucha od razu**: pierwsza
docierająca nuta uruchamia podawanie zegara, a jej czas staje się `t = 0`. Dzięki temu pierwsze
uderzenie intra jest zapisywane (a nie gubione), a nagranie zaczyna się na początku intra.
Jeśli w ciągu 20 s nie nadejdzie żadna nuta, skrypt i tak podaje zegar (czas startu odmierza się
wtedy od zakończenia 20 s).

**Faza taktu.** CX 5 po komunikacie `Stop`/`Start` wznawia grę tam, gdzie został zatrzymany,
więc kolejne nagrania zaczynają się w dowolnym miejscu taktu — `main` i fille nie mają wspólnej
siatki (w praktyce potrafią różnić się o całe uderzenie). Dlatego przed cięciem skrypt
dopasowuje każdy take do patternu `MAIN` (porównanie taktów po nutach i krokach) i tnie na
granicy taktu CX 5, a nie na granicy okna nagrania. Bez tego „fragment MAIN” w intra/breaku
wypadał w połowie taktu i nie był rozpoznawany.

Jeśli ostatni takt sekcji wypadnie urwany (za mało taktów w oknie), skrypt ostrzega:
`ostatni takt urwany (nagraj więcej: --bars-break +1)`.

Wycięcie obcych fragmentów wyłącza `--no-slice`. Bez nagrania `MAIN` w tym samym przebiegu
(np. `--sections intro,break`) skrypt potrafi rozpoznać tylko ciszę — o czym ostrzega.

Latencja CX 5 po komunikacie `Start` (kilka ms) jest korygowana domyślnie: usuwane jest
wyłącznie przesunięcie mniejsze od ćwierci kroku siatki, więc sekcja zaczynająca się pauzą
zachowuje tę pauzę i loopuje się od taktu 1. Wyłączyć: `--no-trim`.

Inne warianty:

```powershell
node capture-rhythms.mjs --rhythms 5 --manual-select --no-split   # jeden .mid z markerami
node capture-rhythms.mjs --rhythms 5 --manual-select --sections main --bars 8
```

### 7.6 Zrzut całości

```powershell
node capture-rhythms.mjs --out out --manual-select --pat --rhythms 1-64
```

Każdy rytm jedzie w swoim tempie fabrycznym i ze swoim metrum.

Przebieg dla każdego rytmu:

1. `INTRO` — „naciśnij INTRO/BREAK przy zatrzymanym rytmie, potem Enter”.
2. `MAIN` — bez interakcji, 4 takty.
3. `BREAK` — „po starcie stuknij INTRO/BREAK w 1. takcie”.
4. `ENDING` — „po starcie naciśnij 2ND FUNCTION w 1. takcie”.

Wynik: `out/01-disco-1-intro.mid`, `…-main.mid`, `…-break.mid`, `…-ending.mid` — i tak dla
każdego z 64 rytmów (256 plików MIDI).

Wznawianie partiami: podaj zakres i dodaj `--skip-existing`, żeby nagrane już rytmy były pomijane
zamiast nagrywane ponownie:

```powershell
node capture-rhythms.mjs --out out --manual-select --pat --rhythms 17-64 --skip-existing
```

Przed każdym rytmem skrypt wypisuje przepis panelowy (przycisk, F-RH, SELECTOR) i tempo.
Cała lista jest w sekcji 11.

> **Uruchamiaj z prawdziwego terminala.** Gdy stdin nie jest TTY, skrypt pomija pytania
> i nagrywa bez czekania — przy `intro/break/ending` skończy się to pustymi sekcjami.

### 7.7 Opcje

| Opcja | Domyślnie | Znaczenie |
|---|---|---|
| `--rhythms` | `1-64` | numery porządkowe z tabeli rytmów, np. `5`, `1-16`, `1-16,33` (alias: `--rhythm`) |
| `--bpm` | tempo fabryczne rytmu | wymuszone tempo nagrania (wysyłany zegar + nagłówek `.mid`) |
| `--beats-per-bar` | metrum rytmu | wymuszone metrum (`3`, `4`, `5`, `6`) |
| `--bars` | `4` | takty patternu głównego |
| `--bars-intro` | `3` | takty intra |
| `--bars-break` | `3` | takty breaku |
| `--bars-ending` | `4` | takty zakończenia |
| `--sections` | `intro,main,break,ending` | które sekcje nagrywać |
| `--no-split` | off | jeden plik na rytm z markerami zamiast 4 osobnych |
| `--no-slice` | off | nie wycinaj obcych taktów ani nie skracaj do najkrótszej pętli |
| `--no-trim` | off | nie koryguj latencji startu CX 5 |
| `--no-norm` | off | nie zapisuj znormalizowanego MIDI (GM + siatka 1/16) |
| `--no-retry` | off | nie pytaj po każdej sekcji (Enter/W/R) |
| `--skip-existing` | off | pomiń rytmy, których główny plik już istnieje w `--out` |
| `--manual-select` | off | rytm wybierasz z panelu, nie Program Change'em |
| `--gap-ms` | `400` | pauza między sekcjami |
| `--out` | `out` | katalog wyjściowy |
| `--name` | nazwa z instrukcji | nadpisz nazwę bazową pliku (przydatne przy F-RH 2) |
| `--pat` | off | zapisz też `.pat`, po jednym na sekcję |
| `--pat-raw` | off | w `.pat` zachowaj oryginalne nuty CX 5 (bez normalizacji do GM) |
| `--pat-steps` | `4` | kroków na uderzenie (4 = 16 kroków w takcie 4/4) |
| `--pat-accent` | `100` | próg velocity, od którego krok trafia do linii `AC` |
| `--audio` | off | nagrywaj też stereo WAV (48 kHz) z kanałów 5/6 Focusrite (MME) |
| `--audio-device` | auto | wymuś identyfikator wejścia audio (domyślnie auto-wykrycie Focusrite) |
| `--audio-rate` | `48000` | częstotliwość próbkowania WAV |
| `--audio-lr` | `5,6` | kanały L/R na wejściu (1-based) |
| `--pc-channel` | `15` | kanał Program Change |

Przykłady:

```powershell
node capture-rhythms.mjs --sections main --rhythms 1-64      # tylko patterny, tempa fabryczne
node capture-rhythms.mjs --rhythms 1-16 --manual-select       # 16 rytmów, 4 pliki każdy
node capture-rhythms.mjs --rhythms 52 --pat                   # 5/4, 168 BPM z tabeli
node capture-rhythms.mjs --rhythms 5 --bpm 96 --pat           # wymuszone 96 BPM
node capture-rhythms.mjs --rhythms 5 --audio                 # dodatkowo WAV z Focusrite
```

### 7.8 Audio (`--audio`)

Oprócz MIDI/PAT skrypt może zapisać **stereo WAV** nagrywany w tym samym czasie co sekcje
(wrocław 5/6 z Focusrite → L/R, 48 kHz, 16 bit):

```powershell
node capture-rhythms.mjs --rhythms 5 --audio --pat --out out
```

Wynik — po jednym pliku na sekcję, obok `.mid`/`.pat`:

```
out/05-disco-3-main.wav     out/05-disco-3-intro.wav
out/05-disco-3-break.wav    out/05-disco-3-ending.wav
```

- Audio jest rejestrowane równolegle z sekcją MIDI (w tym samym przebiegu zegara), wiec
  długość pliku WAV odpowiada **oknu nagrania**: sekcja + 1 dodatkowy takt MAIN na końcu
  (gdyby jakaś nuta się „przegryzała"), a przy `ending` + 2 takty (w tym takt ciszy po
  auto-stopie). MIDI/PAT pozostają przycięte do czystej pętli — WAV zachowuje te dodatkowe
  takty.
- Domyślnie skrypt automatycznie znajduje wejście Focusrite o ≥ 8 kanałach. Jeśli masz
  więcej interfejsów, wskaż ręcznie: `--audio-device <id>` (sprawdź `--list-audio`).
- Kanały L/R: domyślnie `5,6` (1-based) — ustaw jeśli podpiąłeś bębny inaczej:
  `--audio-lr 3,4`.
- Uwaga o sterowniku: wbudowany PortAudio (MME/WASAPI) nie zawiera ASIO. Nagranie działa
  przez MME/WASAPI z natywnym dźwiękiem Focusrite; pełny ASIO (z niższą latencją) wymaga
  osobnej kompilacji PortAudio ze SDK ASIO — na razie nie jest to domyślnie uwzględnione.

### 7.9 Pliki `.pat`

Format zgodny z [drum-patterns](../drum-patterns/README.md) i
[pat2midi](../pat2midi/README.md): wiersz = instrument, `x` = uderzenie, `-` = pauza,
opcjonalna linia `AC` = akcenty.

```
46 --------------x-----------x---x-
42 x-x-x-x-x-x-x---x-x-x-x-x---x---
38 ----x-------x-------x-------x---
36 x---x---x---x---x---x---x---x---
AC ----x-------x-------x-------x---
```

- **Kolejność wierszy:** od najwyższej nuty do najniższej — bas (36) na dole,
  linia `AC` zawsze ostatnia.
- **Nuty są normalizowane do General MIDI.** CX 5 wysyła warianty tego samego
  instrumentu pod różnymi numerami (3 basy: 36/61/62, 2 werble: 38/40, 2 hi-haty
  zamknięte: 42/44 itd.). W `.pat` wszystkie trafiają na jedną nutę GM, a ich kroki
  są scalane — np. KICK (36, 61, 62) zawsze jako `36`, werbel (38, 40) jako `38`.
  Pełna tabela: `GM_DRUM_NOTES` w [capture-rhythms.mjs](capture-rhythms.mjs).
- Dźwięki bez odpowiednika GM (Synthedrum, „Hey", „Aha") zostają pod oryginalnym
  numerem. `--pat-raw` wyłącza normalizację i zapisuje nuty 1:1 jak z CX 5.
- Siatka: `--pat-steps` kroków na uderzenie (domyślnie 16 kroków na takt 4/4).
- Nuty kwantyzowane do najbliższego kroku — to celowe, PAT jest siatką, nie zapisem timing.
- Velocity jest bezstratne tylko przez linię `AC` (krok, w którym cokolwiek zagrało
  ≥ `--pat-accent`). Pełne velocity zostaje w `.mid`.
- Nazwy plików takie same jak `.mid`: `<nr>-<nazwa>-intro.pat`, `-main`, `-break`, `-ending`.

Konwersja z powrotem do MIDI:

```powershell
deno run --allow-read --allow-write --allow-env --allow-net ..\pat2midi\pat2midi.ts out\05-disco-3-main.pat
```

Sprawdzone: `01-disco-1-main.pat` → `pat2midi` → ten sam zestaw nut na tych samych krokach.

### 7.10 Jak to działa

- **Zegar:** `ClockMaster` wysyła `Start`, potem `Clock` (24 PPQN) z korektą dryfu
  (`performance.now()` + `setTimeout`), na końcu `Stop`. Timing nie zależy od jitteru USB.
- **Nagranie:** `Recorder` zapisuje `performance.now()` dla każdego Note On/Off i przelicza
  sekundy na ticki przy `PPQN = 480` — plik wychodzi równo na siatce.
- **Zapis:** własny, minimalny writer SMF (format 0) — bez zależności od biblioteki do MIDI
  files, więc markery i dokładne długości nut są pod pełną kontrolą.
- **Audio:** `AudioRecorder` (naudiodon2/PortAudio, MME) nagrywa 8 kanałów z Focusrite
  równolegle z sekcją MIDI, wyjmuje kanały L/R i zapisuje stereo WAV (`writeStereoWav`) —
  w jednym przebiegu zegara z MIDI.

---

## 8. Mapowanie nut CX 5 (wg instrukcji)

| Nutа | Instrument | Nutа | Instrument |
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
| 48 | Conga Low | 63 | „Hey” |
| 49 | Cymbal Ride | 64 | „Aha” |
| 50 | Conga High | | |

To **nie jest** mapa GM — kilka nut się dubluje (41/43, 42/44, 45/47).
Przy odtwarzaniu w Drum Racku zrób własny preset, nie `GM Drums`.
CX 5 gra maks. **8 instrumentów jednocześnie** — gęste patterny mogą gubić uderzenia
(ograniczenie sprzętu, nie nagrania).

### 8.1 Weryfikacja mapowania — `map-instruments.mjs`

Tabela powyżej pochodzi z instrukcji i jest opisana jako **przykładowa**: ma duplikaty
(41/43, 42/44, 45/47, 54/60), mieszają się w niej nazwy (Bongo/Conga, Snare Rock/Disco),
a trzech instrumentów (`Bass drum Rock`, `Timpani`, `Synthedrum`) nie ma w ogóle.
Pewne mapowanie daje dopiero odczyt z MIDI OUT samego CX 5.

Skrypt prowadzi przez wszystkie **27 dźwięków** i podpowiada, który przycisk nacisnąć:

```powershell
node map-instruments.mjs --checklist   # sama ściągawka przycisków, bez MIDI
node map-instruments.mjs --list        # porty wejściowe
node map-instruments.mjs               # kreator: zagraj dźwięk → zapisz nutę
node map-instruments.mjs --only 13,27  # szybki test crash / synthedrum
```

Na CX 5 włącz nadawanie nut: `PAD/MIDI` (2) → `2ND FUNCT.` (3) aż do
`TRANS INSTR MIDI` → `PAD/MIDI` (2) (na wyświetlaczu `T`). Kanał TX nie ma znaczenia.

Kreator wypisuje grupę i przycisk dla każdego instrumentu (maskę programowania widać
w [programming.png](https://github.com/danielmroczek/wersi-cx5-manual/raw/main/docs/programming.png)), czeka na `Note On`
i porównuje wynik z tabelą z instrukcji:

- ✅ nuta zgodna z tabelą,
- ⚠ inna nuta niż w instrukcji (to jest właśnie powód uruchamiania skryptu),
- ℹ instrument poza tabelą (Timpani, Synthedrum, ewentualnie Bass drum Rock).

Jeśli dla danego dźwięku nie pojawi się żadna nuta (możliwe np. dla analogowego
Synthedrum), naciśnij `s`, aby pominąć instrument.

Wynik trafia do `instrument-map.json` oraz `instrument-map.md`. Przerwanie `q` zapisuje
częściowy pomiar, `--start <1-27>` pozwala wznowić od wybranego instrumentu, a
`--only <1-27>` testuje tylko wskazane dźwięki (np. `--only 13,27`).
Timpani jest traktowane osobno: skrypt zbiera wszystkie 13 dźwięków i zapisuje ich zakres.

Uwaga praktyczna: `MAN. RH.` (13) gra **tylko grupy 1 i 2** — górny rząd
15–22 to grupa 1, dolny 27–34 to grupa 2. **Grupa 3 jest tylko w trybie Program.**
Przyciski F-RH 1 (5) / F-RH 2 (6) to banki rytmów, nie grupy instrumentów —
do grup służą 12/13 i tylko po wejściu w Program.
Procedura: wyłącz `MAN. RH.` (13), jeśli świeci; zgaś `F-RH 1` (5), `F-RH 2` (6)
i `CART` (7); wybierz wolne miejsce 15–22/27–34; `PROGRAM` (1) ×2 → metrum
(np. `18,18`) → `PGM/LEV` (14) → LED on.
Wtedy `I. GR. 1` = 12, `I. GR. 2` = 13, a grupę 3 wybierasz przez
`2ND FUNCT.` (3) + `13` (etykieta `I GR.3`) **albo** wyłączając obie diody
`I. GR. 1` (12) i `I. GR. 2` (13). Na koniec `START/STOP` (35).
G3 na przyciskach: 27 Bass Rock, 28 Trill, 29 Maracas, 30 Crash, 31 Claps,
32 Rimshot, 33 Cowbell hi, 34 Woodblock (górny rząd 15–22 gra to samo głośniej).
Crash najłatwiej sprawdzić jako efekt grupy 1 (`Effect Sel.` (12) + przycisk 24), a
Synthedrum jako efekt grupy 2 (`Effect Sel.` + przycisk 26). `Hey`/`Aha` to również
efekty grupy 2 (przyciski 24/25). Timpani — tryb `2ND FUNCT.` + `Timpani` (1).

### 8.2 Wysyłanie nut do CX 5 — obejście grup przycisków

Zamiast wybierać grupę 3 na panelu, można wysłać nutę z komputera. CX 5 musi być
w trybie **`REC INSTR MIDI`** (na wyświetlaczu `R`), a `MIDI RX CHAN` musi zgadzać
się z kanałem skryptu (domyślnie 16):

```powershell
node map-instruments.mjs --send 37,57          # 37 = Rimshot, 57 = Maracas
node map-instruments.mjs --send 36-64 --delay 900
node map-instruments.mjs --send 37 --channel 10
```

To najlepszy sposób na sprawdzenie instrumentów z grupy 3 (Rimshot, Maracas,
Claps, Woodblock...), gdy wybór grupy na panelu sprawia problem. Skrypt wypisuje
każdą wysłaną nutę; słuchasz, który dźwięk odpowiada.

Ustawienie RX: `PAD/MIDI` (2) → `PROGRAM` (1) aż do `MIDI RX CHAN` → wybierz kanał
(np. 16) → `PAD/MIDI` (2). Tryb odbioru: `PAD/MIDI` (2) → `2ND FUNCT.` (3) aż do
`REC INSTR MIDI` → `PAD/MIDI` (2) (display `R`).

---

## 9. Rozwiązywanie problemów

| Objaw | Przyczyna / rozwiązanie |
|---|---|
| Brak nut w DAW | Zły kanał TX/RX; CX 5 nie jest w `MSYT`; brak zegara |
| CX 5 nie startuje | Nie dostaje `Start (FA)` / zegara; sprawdź `Sync` na wyjściu portu |
| Rytmy grane w złym tempie | Tempomat włączony — wyłącz (9) |
| Program Change nie zmienia rytmu | RX ≠ 15 albo zły tryb; sprawdź `--pc-scan` |
| Wszystko przesunięte o stałą wartość | Latencja interfejsu — `Track Delay` / kompensacja |
| Gubione uderzenia w gęstych patternach | Limit 8 instrumentów jednocześnie w CX 5 |
| Timing „pływa” | Nagrywanie z odsłuchem przez Drum Rack; wyłącz odsłuch |
| Skrypt nie pyta o intro/break | Brak TTY (uruchomione z pipe'a / taska) |

---

## 10. Struktura archiwum

```
out/
├── 01-disco-1-intro.mid      # 2 takty intro
├── 01-disco-1-main.mid       # 4 takty patternu (A/B)
├── 01-disco-1-break.mid      # 2 takty breaku
├── 01-disco-1-ending.mid     # 3 takty: break + auto-stop
├── 01-disco-1-intro.pat      # te same sekcje jako siatka tekstowa
├── 02-disco-1-main.mid       # ten sam pattern w RH 2, inne tempo
├── ...
└── 64-slow-waltz-ending.mid
```

Każdy plik startuje od pierwszego uderzenia. Wzór:
`<nr>-<nazwa z instrukcji>-<sekcja>.<mid|pat>`, gdzie `<nr>` = pozycja w tabeli (1–64).
Numer rozróżnia bliźniacze nazwy (1 i 2 to oba „Disco 1”).

Dodatkowo warto trzymać obok:

- `audio/` — 8 ścieżek audio z wyjść studyjnych (stems),
- `instrument-map.json` / `instrument-map.md` — faktyczne mapowanie nut (sekcja 8.1),
- `notes.md` — uwagi do sesji: co się nie zgadzało, które rytmy wymagały korekty tempa.

---

## 11. Lista rytmów (1–64)

Źródło: dodatek `Appendix Rhythm List and Default Tempos` w instrukcji.
`--rhythms N` przyjmuje numer z pierwszej kolumny. Tempa i metrum są wbudowane w skrypt.

| # | Nazwa (pliki) | Przycisk | F-RH | SELECTOR | BPM | Metrum |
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

`*` metrum wywnioskowane (dodatek nie podaje go wprost): walce jako 3/4, `6/8 March` jako
3 ćwierćnuty = 12 kroków, zgodnie z przykładem programowania 6/8 z instrukcji.

Uwaga o RH 2: to osobne warianty tego samego przycisku, często w zupełnie innym tempie
(np. 1 = 110 BPM, 2 = 140 BPM). Dlatego tempo jest liczone per rytm, a nie raz na sesję.

---

## 12. Kolejność działań (checklista)

- [ ] Focusrite DIN-y podłączone w obie strony
- [ ] CX 5: RX = 15, TX = 16, tryb `MSYT`
- [ ] Pitch OFF (Tempomat może zostać — i tak gramy z zegara komputera)
- [ ] Live: `Sync` ON na wyjściu portu, Record Quantization = None
- [ ] `--probe` — weryfikacja mapowania nut
- [ ] `map-instruments.mjs` — faktyczne mapowanie (sekcja 8.1)
- [ ] Zrzut partiami po 8–16 rytmów, z przerwą na odsłuch
- [ ] Backup: audio-stems + `notes.md`






