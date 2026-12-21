import type { GameState, Ideology, Party, Wplywy, Wydatki } from './types';
import {
  WORKER_CONFIG,
  SCOUT_CONFIG,
  SKARBOWKA_DECAY_BEZ_UMOWY,
  SKARBOWKA_DECAY_ZLECENIE,
  SKARBOWKA_GAIN_UOP,
  ACCOUNTANT_COST,
  ACCOUNTANT_BONUS,
} from './constants';
import { makeRng } from './rng';
import { getWorldModifiers } from './worldEvents';
import partiesData from '../data/parties.json';

const CZYNSZ = 2500;
const BASE_TAX_RATE = 0.15;

const IDEOLOGY_TAX_DELTA: Record<Ideology, number> = {
  radical_left: 0.05,
  moderate_left: 0.03,
  center: 0,
  moderate_right: -0.02,
  radical_right: -0.04,
};

export const INITIAL_INFLATION_RATE = 36;
export const INITIAL_PRICE_INDEX = 0.25;

export type FinancePeriod = 'quarter' | 'year' | 'all';

export interface AggregatedFinances {
  wplywy: Wplywy;
  wydatki: Wydatki;
  totalWplywy: number;
  totalWydatki: number;
  netBalance: number;
  quartersCount: number;
  periodLabel: string;
  hasCurrentTurnActivity: boolean;
  currentTurnWplywy: number;
  currentTurnWydatki: number;
}

export function createEmptyWplywy(): Wplywy {
  return {
    przychodyZDzialalnosci: 0,
    srodkiZKredytow: 0,
    dofinansowania: 0,
    dofinansowaniaSzaraStrefa: 0,
    dochodPasywny: 0,
    splatyZobowiazan: 0,
  };
}

export function createEmptyWydatki(): Wydatki {
  return {
    splacaneKredyty: 0,
    pracownicy: 0,
    czynsz: 0,
    podatki: 0,
    kary: 0,
    wydatkiNieplanowane: 0,
    zakupy: 0,
    inne: 0,
  };
}

function addWplywy(target: Wplywy, src?: Partial<Wplywy>): void {
  if (!src) return;
  target.przychodyZDzialalnosci += src.przychodyZDzialalnosci ?? 0;
  target.srodkiZKredytow += src.srodkiZKredytow ?? 0;
  target.dofinansowania += src.dofinansowania ?? 0;
  target.dofinansowaniaSzaraStrefa += src.dofinansowaniaSzaraStrefa ?? 0;
  target.dochodPasywny += src.dochodPasywny ?? 0;
  target.splatyZobowiazan += src.splatyZobowiazan ?? 0;
}

function addWydatki(target: Wydatki, src?: Partial<Wydatki>): void {
  if (!src) return;
  target.splacaneKredyty += src.splacaneKredyty ?? 0;
  target.pracownicy += src.pracownicy ?? 0;
  target.czynsz += src.czynsz ?? 0;
  target.podatki += src.podatki ?? 0;
  target.kary += src.kary ?? 0;
  target.wydatkiNieplanowane += src.wydatkiNieplanowane ?? 0;
  target.zakupy += src.zakupy ?? 0;
  target.inne += src.inne ?? 0;
}

/**
 * Wylicza bieżącą stawkę podatku dochodowego:
 * - baza 15% + modyfikator ideologii partii premiera,
 * - przy kohabitacji weto prezydenta łagodzi zmianę rządu o 50%,
 * - doliczany jest wpływ aktywnych ustaw z worldEvents.ts (klamra 3%–42%).
 */
export function getTaxRate(state: GameState): number {
  const allParties = partiesData as Party[];
  const premierParty = state.politics?.premierId
    ? allParties.find(p => p.id === state.politics.premierId)
    : undefined;

  const premierDelta = premierParty ? (IDEOLOGY_TAX_DELTA[premierParty.ideology] ?? 0) : 0;

  const presidentPartyId = state.politics?.president?.partyId ?? null;
  const presidentParty = presidentPartyId
    ? allParties.find(p => p.id === presidentPartyId)
    : undefined;

  const presidentDelta = presidentParty ? (IDEOLOGY_TAX_DELTA[presidentParty.ideology] ?? 0) : 0;

  const isCohabitation = premierDelta * presidentDelta < 0;
  const effectiveDelta = isCohabitation ? premierDelta * 0.5 : premierDelta;
  const worldMods = getWorldModifiers(state);

  const rawRate = BASE_TAX_RATE + effectiveDelta + worldMods.taxRateDelta;
  return Math.round(Math.max(0.03, Math.min(0.42, rawRate)) * 1000) / 1000;
}

export function getAggregatedFinances(
  state: GameState,
  period: FinancePeriod
): AggregatedFinances {
  const f = state.company.finances;
  const history = Array.isArray(f.history) ? f.history : [];

  const currentTurnWplywy = sum(f.wplywy);
  const currentTurnWydatki = sum(f.wydatki);
  const hasCurrentTurnActivity = currentTurnWplywy > 0 || currentTurnWydatki > 0;

  const wplywy = createEmptyWplywy();
  const wydatki = createEmptyWydatki();
  let quartersCount = 0;
  let periodLabel = '';

  if (period === 'quarter') {
    if (history.length === 0) {
      addWplywy(wplywy, f.wplywy);
      addWydatki(wydatki, f.wydatki);
      quartersCount = 1;
      periodLabel = `${state.year} Q${state.quarter} (w trakcie)`;
    } else {
      const last = history[history.length - 1];
      addWplywy(wplywy, last.wplywy);
      addWydatki(wydatki, last.wydatki);
      quartersCount = 1;
      periodLabel = `${last.year} Q${last.quarter} (ostatni rozliczony kwartał)`;
    }
  } else if (period === 'year') {
    if (history.length === 0) {
      addWplywy(wplywy, f.wplywy);
      addWydatki(wydatki, f.wydatki);
      quartersCount = 1;
      periodLabel = `Ostatnie 4 kwartały (${state.year} Q${state.quarter} — w trakcie)`;
    } else {
      const slice = history.slice(-4);
      for (const entry of slice) {
        addWplywy(wplywy, entry.wplywy);
        addWydatki(wydatki, entry.wydatki);
      }
      quartersCount = slice.length;
      const first = slice[0];
      const last = slice[slice.length - 1];
      periodLabel =
        slice.length === 1
          ? `${last.year} Q${last.quarter} (1 z 4 kwartałów)`
          : `${first.year} Q${first.quarter} – ${last.year} Q${last.quarter} (${slice.length} kw.)`;
    }
  } else {
    for (const entry of history) {
      addWplywy(wplywy, entry.wplywy);
      addWydatki(wydatki, entry.wydatki);
    }
    addWplywy(wplywy, f.wplywy);
    addWydatki(wydatki, f.wydatki);
    quartersCount = history.length + (hasCurrentTurnActivity || history.length === 0 ? 1 : 0);
    periodLabel =
      history.length === 0
        ? `Od początku działalności (${state.year} Q${state.quarter})`
        : `Od początku działalności (${history.length} rozliczonych kw.${hasCurrentTurnActivity ? ' + bieżąca tura' : ''})`;
  }

  const totalWplywy = sum(wplywy);
  const totalWydatki = sum(wydatki);

  return {
    wplywy,
    wydatki,
    totalWplywy,
    totalWydatki,
    netBalance: totalWplywy - totalWydatki,
    quartersCount,
    periodLabel,
    hasCurrentTurnActivity,
    currentTurnWplywy,
    currentTurnWydatki,
  };
}

export function getPriceIndex(state: GameState): number {
  const idx = state.macroStats?.priceIndex;
  return typeof idx === 'number' && Number.isFinite(idx) && idx > 0 ? idx : 1;
}

export function getInflationRate(state: GameState): number {
  const rate = state.macroStats?.inflationRate;
  return typeof rate === 'number' && Number.isFinite(rate) ? rate : 5;
}

export function scaleByInflation(amount: number, state: GameState): number {
  return Math.round(amount * getPriceIndex(state));
}

export function getLoanQuarterlyRate(
  source: 'bank' | 'szara_strefa',
  annualInflationRate: number,
  loanRateDelta = 0
): number {
  const safeAnnual = Math.max(0, annualInflationRate);
  const quarterlyInflation = Math.pow(1 + safeAnnual / 100, 0.25) - 1;
  const bankRate = Math.min(0.15, Math.max(0.02, 0.015 + quarterlyInflation * 0.85));
  const base = source === 'bank' ? bankRate : bankRate + 0.045;
  const raw = Math.max(0.015, Math.min(0.25, base + loanRateDelta));
  return Math.round(raw * 1000) / 1000;
}

function getTargetInflationForYear(year: number): number {
  if (year <= 1989) return 36;
  if (year === 1990) return 42;
  if (year === 1991) return 30;
  if (year === 1992) return 22;
  if (year === 1993) return 18;
  if (year === 1994) return 14;
  if (year === 1995) return 11;
  if (year === 1996) return 9;
  if (year === 1997) return 7.5;
  if (year === 1998) return 6;
  if (year === 1999) return 5;
  if (year === 2000) return 4.5;
  if (year === 2001) return 3.5;
  return 3.0;
}

export function tickEconomy(state: GameState): GameState {
  const oldProfitability = state.profitabilityScore;
  const c = structuredClone(state.company);
  const f = c.finances;
  const priceIndex = getPriceIndex(state);
  const worldMods = getWorldModifiers(state);

  const quarterlyRevenue = Math.max(0, f.wplywy.przychodyZDzialalnosci);

  const scouts = c.scouts ?? { sales: 0, product: 0 };
  const rawScoutWages =
    (scouts.sales ?? 0)         * SCOUT_CONFIG.sales.wage +
    (scouts.product ?? 0)       * SCOUT_CONFIG.product.wage +
    (scouts.buyers ?? 0)        * SCOUT_CONFIG.buyers.wage +
    (scouts.juniorAnalyst ?? 0) * SCOUT_CONFIG.juniorAnalyst.wage +
    (scouts.seniorAnalyst ?? 0) * SCOUT_CONFIG.seniorAnalyst.wage;

  const rawLegalWages =
    c.employees.zlecenie * WORKER_CONFIG.zlecenie.wage +
    c.employees.uop      * WORKER_CONFIG.uop.wage +
    rawScoutWages;
  const rawIllegalWages = c.employees.bezUmowy * WORKER_CONFIG.bezUmowy.wage;

  const legalWages = Math.round(rawLegalWages * priceIndex * worldMods.wageMultiplier);
  const wages = Math.round((rawLegalWages + rawIllegalWages) * priceIndex * worldMods.wageMultiplier);
  const rent = Math.round(CZYNSZ * priceIndex);

  const unstableContractsDecay =
    (c.employees.bezUmowy * SKARBOWKA_DECAY_BEZ_UMOWY +
      c.employees.zlecenie * SKARBOWKA_DECAY_ZLECENIE) *
    worldMods.taxOfficePenaltyMultiplier;

  let skarbowkaDelta = unstableContractsDecay + c.employees.uop * SKARBOWKA_GAIN_UOP;

  let accountantCost = 0;
  if (c.hasAccountant) {
    skarbowkaDelta += ACCOUNTANT_BONUS;
    accountantCost = Math.round(ACCOUNTANT_COST * priceIndex);
  }

  // Podatek od DOCHODU: przychód minus koszty uzyskania (zakupy, czynsz, księgowa, legalne pensje, scouci i analitycy)
  // Pracownicy bez umowy nie tworzą tarczy podatkowej
  const deductibleCosts = Math.max(0, f.wydatki.zakupy) + rent + accountantCost + legalWages;
  const taxableIncome = Math.max(0, quarterlyRevenue - deductibleCosts);
  const taxRate = getTaxRate(state);
  const taxes = Math.max(0, Math.round(taxableIncome * taxRate));

  let loanPayments = 0;
  for (const loan of c.loans) {
    if (loan.remaining <= 0) continue;
    const installment = loan.remaining / Math.max(1, loan.quartersLeft);
    const interest = loan.remaining * loan.interestRate;
    loanPayments += Math.round(installment + interest);
    loan.remaining = Math.max(0, Math.round(loan.remaining - installment));
    loan.quartersLeft -= 1;
  }

  c.reputation.opiniaSkarbowa = Math.max(0, Math.min(100, c.reputation.opiniaSkarbowa + skarbowkaDelta));

  f.wydatki.pracownicy += wages;
  f.wydatki.czynsz += rent;
  f.wydatki.podatki += taxes;
  f.wydatki.splacaneKredyty += loanPayments;
  f.wydatki.inne += accountantCost;

  const periodicOutflow = wages + rent + taxes + loanPayments + accountantCost;
  f.stanKonta = Math.round(f.stanKonta - periodicOutflow);

  if (state.ceo.flags.includes('hipnoza_dziala')) {
    const bonus = Math.round(5000 * priceIndex);
    c.finances.stanKonta += bonus;
    c.finances.wplywy.dochodPasywny += bonus;
  }
  if (state.ceo.flags.includes('hipnoza_nie_dziala')) {
    const penalty = Math.round(5000 * priceIndex);
    c.finances.stanKonta -= penalty;
    c.finances.wydatki.wydatkiNieplanowane += penalty;
  }

  state.company = c;

  if (f.stanKonta < 0) {
    state.bankruptWarningTurns = (state.bankruptWarningTurns ?? 0) + 1;
  } else {
    state.bankruptWarningTurns = 0;
  }

  // --- Kondycja / rentowność ---
  let score = 50;

  if (c.size === 'micro') score += 10;
  else if (c.size === 'small') score += 5;
  else if (c.size === 'medium') score -= 5;
  else if (c.size === 'large') score -= 10;
  else if (c.size === 'very_large') score -= 15;
  else if (c.size === 'corporation') score -= 20;

  const operatingCosts = wages + rent;
  if (operatingCosts > 0) {
    const ratio = quarterlyRevenue / operatingCosts;
    score += Math.max(-20, Math.min(20, (ratio - 1) * 10));
  }

  const avgRep = (c.reputation.opiniaBranza + c.reputation.opiniaPubliczna) / 2;
  score += (avgRep - 50) / 2;

  state.profitabilityScore = Math.max(0, Math.min(100, Math.round(score)));

  const diff = state.profitabilityScore - oldProfitability;
  if (diff > 5) state.profitabilityTrend = 'up2';
  else if (diff > 0) state.profitabilityTrend = 'up1';
  else if (diff < -5) state.profitabilityTrend = 'down2';
  else if (diff < 0) state.profitabilityTrend = 'down1';
  else state.profitabilityTrend = 'neutral';

  // --- Makroekonomia (bezrobocie, rozwój, inflacja + szoki globalne) ---
  const macroRng = makeRng(state.seed, state.turn + 555);
  state.macroStats.unemployment = Math.max(
    0,
    Math.min(100, state.macroStats.unemployment + (macroRng.next() > 0.5 ? 1 : -1))
  );
  state.macroStats.development = Math.max(
    0,
    Math.min(100, state.macroStats.development + (macroRng.next() > 0.6 ? 1 : 0))
  );

  const currentInflation = getInflationRate(state);
  const targetInflation = Math.max(
    0.5,
    getTargetInflationForYear(state.year) + worldMods.inflationTargetDelta
  );
  const pull = (targetInflation - currentInflation) * 0.35;
  const noise = (macroRng.next() - 0.5) * 4;
  const devNudge =
    state.macroStats.development > 65 ? -0.3 : state.macroStats.development < 30 ? 0.4 : 0;

  const nextInflation = Math.round(
    Math.max(0.5, Math.min(90, currentInflation + pull + noise + devNudge)) * 10
  ) / 10;

  const quarterlyFactor = Math.pow(1 + nextInflation / 100, 0.25);
  const nextPriceIndex = Math.round(priceIndex * quarterlyFactor * 10000) / 10000;

  state.macroStats.inflationRate = nextInflation;
  state.macroStats.priceIndex = nextPriceIndex;

  if (state.year >= 1996 && !state.denominated) {
    state.denominated = true;
  }

  return state;
}

function sum(obj: Wplywy | Wydatki): number {
  return (Object.values(obj) as number[]).reduce((a, b) => a + b, 0);
}