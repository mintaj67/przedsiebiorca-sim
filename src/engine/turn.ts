import type { GameState, EventEffects, Activity, ChoiceResult } from './types';
import { makeRng } from './rng';
import { tickEconomy, createEmptyWplywy, createEmptyWydatki, getTaxRate } from './economy';
import { formatMoney } from './currency';
import { tickPolitics } from './politics';
import { rollEvents, matchesConditions } from './events';
import { recomputeReputation } from './reputation';
import { BANKRUPT_GRACE_TURNS, MAX_NEWS } from './constants';
import activitiesData from '../data/activities.json';
import {
  generatePassiveNews,
  processExpiredActions,
  checkMafiaInvitation,
  checkTaxOfficeNotice,
  checkEmployeeUnrest,
} from './news';
import {
  applyEffects,
  resolvePendingSales,
  resolvePendingServices,
  recordTurnAction,
  captureUndoSnapshot,
} from './actions';
import {
  resolvePendingNegotiations,
  resolvePendingAuctions,
  resolveTradeReceivables,
} from './negotiations';
import { resolvePendingSellFrauds, resolvePendingBuyFrauds } from './fraud';
import { scheduleNextWhiteRaven } from './tradeHelper';
import { tickWorldEvents } from './worldEvents';
import { startTaxCombat } from './combat';
import { startChase } from './chase';
import { tickCompetitors, snapshotPlayer, INTERACTIONS_PER_TURN } from './competition';

const INSTANT_BANKRUPTCY_LIMIT = -100_000;
const ACTIVITIES_PER_TURN = 3;
const CHASE_MAFIA_THRESHOLD = 25;
const CHASE_CHANCE = 0.3;

const REPUTATION_LABELS: Record<string, string> = {
  branza: 'Branża',
  opiniaPubliczna: 'Opinia publiczna',
  opiniaPracownicy: 'Opinia pracowników',
  opiniaBranza: 'Opinia w branży',
  opiniaMafia: 'Opinia wśród mafii',
  opiniaMedia: 'Opinia w mediach',
  opiniaPolitycy: 'Opinia wśród polityków',
  opiniaSkarbowa: 'Opinia skarbówki',
  ogolna: 'Reputacja ogólna',
};

const CONTRACT_LABELS: Record<string, string> = {
  bezUmowy: 'bez umowy',
  zlecenie: 'zlecenie',
  uop: 'umowa o pracę',
};

const SCOUT_LABELS: Record<string, string> = {
  sales: 'scout sprzedażowy',
  product: 'scout produktowy',
  buyers: 'scout kupców',
  juniorAnalyst: 'młodszy analityk finansowy',
  seniorAnalyst: 'starszy analityk finansowy',
};

const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toLocaleString('pl-PL')}`;

function describeEffects(e: EventEffects): string[] {
  const lines: string[] = [];
  if (e.stanKonta) lines.push(`Stan konta: ${signed(e.stanKonta)} PLN`);
  if (e.reputation) {
    for (const [k, v] of Object.entries(e.reputation)) {
      if (!v) continue;
      lines.push(`${REPUTATION_LABELS[k] ?? k}: ${signed(v)}`);
    }
  }
  if (e.wydatki) {
    for (const [k, v] of Object.entries(e.wydatki)) {
      if (!v) continue;
      lines.push(`Wydatki (${k}): ${signed(v)}`);
    }
  }
  if (e.wplywy) {
    for (const [k, v] of Object.entries(e.wplywy)) {
      if (!v) continue;
      lines.push(`Wpływy (${k}): ${signed(v)}`);
    }
  }
  if (e.employeesDelta) {
    for (const [k, v] of Object.entries(e.employeesDelta)) {
      if (!v) continue;
      lines.push(`Pracownicy (${CONTRACT_LABELS[k] ?? k}): ${signed(v)}`);
    }
  }
  if (e.divideFinances) lines.push('Podział finansów');
  if (e.addItem) lines.push(`Nowy przedmiot: ${e.addItem}`);
  if (e.setParty) lines.push(`Zmiana strony politycznej: ${e.setParty}`);
  if (e.joinMafia) lines.push('Dołączasz do mafii');
  if (e.leaveMafia) lines.push('Opuszczasz mafię');
  if (e.setCurrentPartyId) lines.push(`Wstępujesz do partii: ${e.setCurrentPartyId}`);
  if (e.flagsAdd?.length) lines.push(`Nowe znaczniki: ${e.flagsAdd.join(', ')}`);
  if (e.flagsRemove?.length) lines.push(`Usunięte znaczniki: ${e.flagsRemove.join(', ')}`);
  if (lines.length === 0) lines.push('Brak widocznych skutków.');
  return lines;
}

export function nextTurn(state: GameState): GameState {
  if (state.gameOver) return state;

  let s = structuredClone(state);
  const rng = makeRng(s.seed, s.turn);
  const quarters = 1;
  s.pace = 'quarter';
  const oldPhase = s.phase;

  const closingYear = s.year;
  const closingQuarter = s.quarter;

  s.playerPrev = snapshotPlayer(s);

  // 1. AKTUALIZACJA CZASU
  s.turn += 1;
  const totalQuarters = s.year * 4 + (s.quarter - 1) + quarters;
  s.year = Math.floor(totalQuarters / 4);
  s.quarter = ((totalQuarters % 4) + 1) as 1 | 2 | 3 | 4;
  s.phase = s.year < 2005 ? 'chaos' : s.year < 2030 ? 'duopol' : 'invasion';

  if (s.phase !== oldPhase) {
    s.ceo.partySwitchesByPhase[s.phase] = 0;
  }

  // 1b. WCIELENIE ZAKONTRAKTOWANYCH PRACOWNIKÓW, SCOUTÓW I ANALITYKÓW Z POPRZEDNIEJ TURY
  const joinedSummaryParts: string[] = [];

  if (Array.isArray(s.pendingHires) && s.pendingHires.length > 0) {
    const joinedByContract: Record<string, number> = {};
    for (const hire of s.pendingHires) {
      s.company.employees[hire.contract] = (s.company.employees[hire.contract] ?? 0) + hire.count;
      joinedByContract[hire.contract] = (joinedByContract[hire.contract] ?? 0) + hire.count;
    }
    s.pendingHires = [];

    for (const [c, n] of Object.entries(joinedByContract)) {
      joinedSummaryParts.push(`+${n} (${CONTRACT_LABELS[c] ?? c})`);
    }
  }

  if (Array.isArray(s.pendingScoutHires) && s.pendingScoutHires.length > 0) {
    if (!s.company.scouts) s.company.scouts = { sales: 0, product: 0 };
    const joinedByScout: Record<string, number> = {};
    for (const hire of s.pendingScoutHires) {
      s.company.scouts[hire.scoutType] = (s.company.scouts[hire.scoutType] ?? 0) + hire.count;
      joinedByScout[hire.scoutType] = (joinedByScout[hire.scoutType] ?? 0) + hire.count;
    }
    s.pendingScoutHires = [];

    for (const [st, n] of Object.entries(joinedByScout)) {
      joinedSummaryParts.push(`+${n} (${SCOUT_LABELS[st] ?? st})`);
    }
  }

  if (joinedSummaryParts.length > 0) {
    s.news.unshift({
      id: `hires_joined_${s.turn}_${s.news.length}`,
      turn: s.turn,
      year: s.year,
      quarter: s.quarter,
      headline: 'Nowi pracownicy rozpoczęli pracę',
      body: `Do załogi dołączyli zakontraktowani wcześniej pracownicy: ${joinedSummaryParts.join(', ')}. Są już aktywni w firmie.`,
      category: 'economy',
      read: false,
    });
    if (s.news.length > MAX_NEWS) s.news.pop();
  }

  // 2. EKONOMIA, ROZLICZENIA I KONKURENCJA
  const salesSummary = resolvePendingSales(s);
  const servicesSummary = resolvePendingServices(s);
  const receivablesSummary = resolveTradeReceivables(s);
  s = tickEconomy(s);
  s = tickCompetitors(s, 0);

  // 2a. CZYTELNE PODSUMOWANIE KWARTAŁU (DOCHÓD NA GÓRZE -> PRZYCHÓD -> ODDZIELONY STAN KONTA)
  const wpl = s.company.finances.wplywy;
  const wyd = s.company.finances.wydatki;
  const totalWplywy = (Object.values(wpl) as number[]).reduce((a, b) => a + b, 0);
  const totalWydatki = (Object.values(wyd) as number[]).reduce((a, b) => a + b, 0);
  const netResult = totalWplywy - totalWydatki;
  const taxRatePct = (getTaxRate(s) * 100).toFixed(1).replace(/\.0$/, '');
  const netIcon = netResult > 0 ? '▲' : netResult < 0 ? '▼' : '▶';

  const balanceLines = [
    `BILANS KWARTAŁU (${closingYear} Q${closingQuarter}):`,
    `══════════════════════════════════`,
    `${netIcon} DOCHÓD (WYNIK NETTO): ${formatMoney(netResult, s, { signed: true })}`,
    `══════════════════════════════════`,
    `• Przychód z działalności: ${formatMoney(wpl.przychodyZDzialalnosci, s)}`,
    `• Łączne wpływy: ${formatMoney(totalWplywy, s)}`,
    `• Łączne koszty: ${formatMoney(totalWydatki, s)}`,
    `• Podatek dochodowy (${taxRatePct}%): ${formatMoney(wyd.podatki, s)}`,
    ``,
    `──────────────────────────────────`,
    `🏦 STAN KONTA PO ROZLICZENIU: ${formatMoney(s.company.finances.stanKonta, s)}`,
    `──────────────────────────────────`,
  ];

  const costDetails: string[] = [];
  if (wyd.czynsz > 0) costDetails.push(`• Czynsz: ${formatMoney(wyd.czynsz, s)}`);
  if (wyd.pracownicy > 0) costDetails.push(`• Pracownicy, scouci i analitycy: ${formatMoney(wyd.pracownicy, s)}`);
  if (wyd.zakupy > 0) costDetails.push(`• Zakupy i inwestycje: ${formatMoney(wyd.zakupy, s)}`);
  if (wyd.splacaneKredyty > 0) costDetails.push(`• Raty kredytów: ${formatMoney(wyd.splacaneKredyty, s)}`);
  if (wyd.inne > 0) costDetails.push(`• Księgowa i inne: ${formatMoney(wyd.inne, s)}`);
  if (wyd.kary > 0) costDetails.push(`• Kary i reklamacje: ${formatMoney(wyd.kary, s)}`);
  if (wyd.wydatkiNieplanowane > 0) costDetails.push(`• Wydatki nieplanowane: ${formatMoney(wyd.wydatkiNieplanowane, s)}`);

  const sections: string[] = [balanceLines.join('\n')];
  if (costDetails.length > 0) {
    sections.push(`SZCZEGÓŁY KOSZTÓW:\n${costDetails.join('\n')}`);
  }
  if (salesSummary.lines.length > 0) {
    const repNote =
      salesSummary.turnoverRepGain > 0
        ? `\n★ Udane transakcje poprawiły opinię w branży o +${salesSummary.turnoverRepGain} pkt.`
        : '';
    sections.push(`TRANSAKCJE HANDLOWE I ZBYT:\n${salesSummary.lines.join('\n')}${repNote}`);
  }
  if (receivablesSummary.lines.length > 0) {
    sections.push(`WPŁYWY Z RAT KONTRAHENTÓW:\n${receivablesSummary.lines.join('\n')}`);
  }
  if (servicesSummary.lines.length > 0) {
    sections.push(`USŁUGI:\n${servicesSummary.lines.join('\n')}`);
  }

  s.news.unshift({
    id: `quarterly_summary_${s.turn}_${s.news.length}`,
    turn: s.turn,
    year: s.year,
    quarter: s.quarter,
    headline: `Podsumowanie ${closingYear} Q${closingQuarter} · Dochód: ${formatMoney(netResult, s, { signed: true })}`,
    body: sections.join('\n\n'),
    category: 'economy',
    read: false,
  });
  if (s.news.length > MAX_NEWS) s.news.pop();

  // 2b. ARCHIWIZACJA ZAMKNIĘTEGO KWARTAŁU I RESET BIEŻĄCEJ TURY
  if (!Array.isArray(s.company.finances.history)) {
    s.company.finances.history = [];
  }
  s.company.finances.history.push({
    turn: s.turn,
    year: closingYear,
    quarter: closingQuarter,
    stanKonta: s.company.finances.stanKonta,
    wplywy: structuredClone(s.company.finances.wplywy),
    wydatki: structuredClone(s.company.finances.wydatki),
  });
  s.company.finances.wplywy = createEmptyWplywy();
  s.company.finances.wydatki = createEmptyWydatki();

  // 3. POLITYKA I EVENTY
  s = tickPolitics(s);
  s.pendingEvents = rollEvents(s);
  if (s.pendingEvents.length > 0) {
    s.lastEventTurn = s.turn;
  }
  s.company.reputation = recomputeReputation(s);

  if (s.bankruptWarningTurns >= BANKRUPT_GRACE_TURNS && s.company.finances.stanKonta < 0) {
    s.gameOver = { reason: 'Bankructwo — nie spłaciłeś długów' };
  }
  if (s.company.reputation.ogolna <= 0) {
    s.gameOver = { reason: 'Utrata reputacji' };
  }
  if (s.gameOver) return s;

  // 4. REJESTR RUNDY, LIMITY TURY, ZJAWISKA GLOBALNE, NEGOCJACJE/OSZUSTWA I POWIADOMIENIA
  s.currentActivities = rollActivities(s, rng);
  s.chosenActivityThisTurn = null;
  s.productionWorkersUsedThisTurn = 0;  
  state.productionOfferPurchasedThisTurn = {};
  s.productionUsedThisTurn = 0;
  s.tradeBoughtThisTurn = 0;
  s.tradeSoldThisTurn = 0;
  s.tradeOfferPurchasedThisTurn = {};
  s.priceInquiriesUsedThisTurn = 0;
  s.revealedBuyerPrices = {};
  s.fraudAttemptedThisTurn = {};
  s.turnActions = [];
  s.undoStack = [];
  s.lastTradeNotice = null;
  s.lastChoiceResult = null;
  s.interactionPoints = INTERACTIONS_PER_TURN;

  resolvePendingNegotiations(s);
  resolvePendingAuctions(s);
  resolvePendingSellFrauds(s);
  resolvePendingBuyFrauds(s);
  generatePassiveNews(s);
  scheduleNextWhiteRaven(s);
  tickWorldEvents(s);
  checkMafiaInvitation(s);
  checkTaxOfficeNotice(s);
  processExpiredActions(s);
  checkEmployeeUnrest(s);

  if (s.gameOver) return s;

  if (s.skarbowkaVisitTurn !== null && s.turn === s.skarbowkaVisitTurn && !s.activeCombat) {
    startTaxCombat(s);
  }

  if (!s.activeChase && !s.activeCombat && s.ceo.inMafia === false && s.company.reputation.opiniaMafia < CHASE_MAFIA_THRESHOLD) {
    const chaseRng = makeRng(s.seed, s.turn * 99 + 1);
    if (chaseRng.next() < CHASE_CHANCE) {
      startChase(s);
    }
  }

  return s;
}

function rollActivities(state: GameState, rng: ReturnType<typeof makeRng>): string[] {
  const pool = (activitiesData as Activity[])
    .filter((a) => matchesConditions(state, a.conditions))
    .map((a) => ({ id: a.id, weight: a.weight > 0 ? a.weight : 1 }));

  const picked: string[] = [];
  while (picked.length < ACTIVITIES_PER_TURN && pool.length > 0) {
    const item = rng.weighted(pool);
    picked.push(item.id);
    pool.splice(pool.findIndex((p) => p.id === item.id), 1);
  }
  return picked;
}

export function consumeActivity(state: GameState, activityId: string): GameState {
  if (state.gameOver) return state;
  if (state.chosenActivityThisTurn) return state;
  if (!state.currentActivities.includes(activityId)) return state;

  const activity = (activitiesData as Activity[]).find((a) => a.id === activityId);
  if (!activity) return state;

  const s = captureUndoSnapshot(state);
  applyEffects(s, activity.effects);
  s.chosenActivityThisTurn = activityId;
  s.company.reputation = recomputeReputation(s);

  recordTurnAction(s, {
    icon: '⚡',
    category: 'Aktywność',
    text: `Wykonano aktywność kwartalną: ${activity.label}.`,
    target: 'activity',
    canUndo: false,
  });

  if (s.company.reputation.ogolna <= 0) {
    s.gameOver = { reason: 'Utrata reputacji' };
  }
  return s;
}

export function resolveEventChoice(state: GameState, eventId: string, choiceId: string): GameState {
  const ev = state.pendingEvents.find((e) => e.id === eventId);
  const choice = ev?.choices.find((c) => c.id === choiceId);
  if (!ev || !choice) return state;

  const s = structuredClone(state);
  const rng = makeRng(s.seed, s.turn * 31 + s.history.length);

  let gambleResult: 'win' | 'lose' | undefined;
  let effects: EventEffects | undefined;
  let outcomeDescription: string | undefined;

  if (choice.outcomes && choice.outcomes.length > 0) {
    const picked = rng.weighted(choice.outcomes);
    effects = picked.effects;
    outcomeDescription = picked.description;
  } else if (choice.gamble) {
    if (rng.next() < choice.gamble.winChance) {
      effects = choice.gamble.onWin;
      gambleResult = 'win';
      outcomeDescription = choice.gamble.winText;
    } else {
      effects = choice.gamble.onLose;
      gambleResult = 'lose';
      outcomeDescription = choice.gamble.loseText;
    }
  } else {
    effects = choice.effects;
  }
  if (effects) applyEffects(s, effects);

  const result: ChoiceResult = {
    eventId: ev.id,
    eventTitle: ev.title,
    choiceId: choice.id,
    choiceLabel: choice.label,
    consequenceLines: effects ? describeEffects(effects) : ['Brak efektów.'],
    gambleResult,
    outcomeDescription,
  };

  s.pendingEvents = [];
  s.history.push(eventId);
  s.lastChoiceResult = result;
  s.company.reputation = recomputeReputation(s);

  if (s.company.finances.stanKonta < INSTANT_BANKRUPTCY_LIMIT) {
    s.gameOver = { reason: 'Bankructwo — nie spłaciłeś długów' };
  }
  if (s.company.reputation.ogolna <= 0) {
    s.gameOver = { reason: 'Utrata reputacji' };
  }

  return s;
}

export function dismissConsequence(state: GameState): GameState {
  const s = structuredClone(state);
  s.lastChoiceResult = null;
  return s;
}