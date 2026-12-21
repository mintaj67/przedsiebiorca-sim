# Polski Przedsiębiorca Simulator (PLPS) — dokument projektu

## 1. Czym jest ta gra
Turowy symulator polskiego przedsiębiorcy osadzony w latach **1989–2005**. Gracz zakłada firmę po wejściu reformy Wilczka (1 stycznia 1989) i prowadzi ją w realiach transformacji ustrojowej, zmieniającej się koniunktury, inflacji, polityki, fiskusa oraz rywalizacji z innymi firmami. Inspiracje: *Polski Piłkarz Simulator*, *Football Manager*, *Papers, Please*, *Democracy 4*.

**Tempo i zakres czasowy:**
* Kampania obejmuje lata **1989–2005** przy stałym tempie **kwartalnym** (usunięto tryb roczny oraz obsługę języka angielskiego).
* **Filary działalności (`branches.json`):** `Handel`, `Produkcja` oraz `Usługi` (w tym działalności odblokowywane z czasem, np. handel bronią, światłowody, internetowy portal horyzontalny, kafejka internetowa). Nie prowadzi się jednocześnie czystego `Handlu` i `Produkcja + Handel` jako osobnych trybów — wybrane filary (od 1 do 3, z uwzględnieniem synergii podkategorii) określają profil i wymogi kadrowe firmy, a usługi działają w trybie stałych zleceń/slotów kadrowych.
* **Finał kariery (2005 — w toku):** na koniec kampanii generowana jest okładka czasopisma i artykuł — **tytuł periodyku** zależy od rozmiaru firmy, a **ekspozycja na okładce i długość artykułu** od miejsca w rankingu.

## 2. Stack techniczny
* **TypeScript** + **React** + **Vite**
* **Zustand** — stan gry (podzielony na slice'y) oraz ustawienia (`settingsStore.ts`)
* **Tailwind CSS** + zmienne CSS (`data-theme`) — stylowanie i **9 skórek**
* **Vitest** — testy jednostkowe
* **seedrandom** — deterministyczne RNG (dla zapisów, symulacji i testów)
* **localStorage** — zapisy gry i ustawienia (`pp-saves-v1` / `pp-save-v1`, `pp-settings-v1`)

## 3. Struktura kodu
```text
przedsiebiorca-sim/
├── src/
│   ├── main.tsx                # entry point React
│   ├── App.tsx                 # router głównych ekranów
│   ├── index.css               # Tailwind + zmienne motywów (data-theme)
│   ├── engine/                 # SILNIK — czysty TS, bez zależności od Reacta
│   │   ├── types.ts            # typy i interfejsy stanu, handlu, konkurencji, usług
│   │   ├── constants.ts        # stałe, cenniki, progi, konfiguracje
│   │   ├── rng.ts              # seedowany RNG
│   │   ├── initialState.ts     # stan początkowy, harmonogram partii, start ligi
│   │   ├── turn.ts             # pętla tury (kwartał), rozliczenia, archiwizacja, limity
│   │   ├── actions.ts          # akcje natychmiastowe, undoStack, turnActions
│   │   ├── economy.ts          # podatki, koszty, inflacja (Model 2), rentowność
│   │   ├── currency.ts         # formatMoney (×10 000 przed denominacją / PLN od 1995)
│   │   ├── politics.ts         # wybory parlamentarne/prezydenckie, koalicje, partie
│   │   ├── reputation.ts       # kaskady reputacji, dokładność przewidywań
│   │   ├── events.ts           # warunki i losowanie eventów
│   │   ├── worldEvents.ts      # zjawiska globalne i ustawy (do 3 naraz, HUD)
│   │   ├── combat.ts           # walka ze Skarbówką
│   │   ├── chase.ts            # ucieczka przed mafią (canvas w czasie rzeczywistym)
│   │   ├── news.ts             # newsy, plotki, sondaże, ActionableNews
│   │   ├── activityHelper.ts   # kategorie, prefiksy nazw, wymagani pracownicy, synergie
│   │   ├── tradeHelper.ts      # dostawcy, odbiorcy, specjalne towary, Biały Kruk
│   │   ├── productionHelper.ts # moce produkcyjne, narzędzia, surowce, wyceny
│   │   └── servicesHelper.ts   # sloty kadrowe i katalog usług
│   ├── data/                   # DANE (JSON)
│   │   ├── events.json
│   │   ├── activities.json
│   │   ├── branches.json
│   │   ├── parties.json
│   │   ├── presidential_elections.json
│   │   ├── trade_data.json
│   │   └── custom_news.json
│   ├── store/
│   │   ├── gameStore.ts
│   │   ├── autosave.ts
│   │   ├── settingsStore.ts
│   │   └── slices/
│   │       ├── gameSlice.ts
│   │       ├── newsSlice.ts
│   │       ├── combatSlice.ts
│   │       └── chaseSlice.ts
│   └── ui/
│       ├── Dashboard.tsx       # układ FM × Retro (Wariant A), sidebar, HUD, MinigameHost
│       ├── themes.ts           # definicje 9 motywów
│       ├── ui-labels.ts        # polskie etykiety i opisy
│       ├── components/
│       └── screens/
├── package.json
└── PROJEKT.md