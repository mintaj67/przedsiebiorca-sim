import type { GameState, NewsItem } from './types';
import { makeRng } from './rng';
import {
  MAX_NEWS,
  MAFIA_INVITATION_THRESHOLD,
  MAFIA_INVITATION_MIN_GAP_RETRY,
  MAFIA_INVITATION_MIN_GAP_FIRST,
  MAFIA_INVITATION_RETRY_CHANCE,
  MAFIA_INVITATION_EXPIRES_IN,
  SKARBOWKA_THRESHOLD,
  SKARBOWKA_PREPARE_TURNS,
  FLOWERS_COST,
  FLOWERS_BONUS,
} from './constants';
import { applyEffects } from './actions';
import { getWorldModifiers } from './worldEvents';

export function addNewsItem(state: GameState, item: Omit<NewsItem, 'read'>): void {
  const fullItem: NewsItem = { ...item, read: false };
  state.news.unshift(fullItem);
  if (state.news.length > MAX_NEWS) state.news.pop();
}

export function generatePassiveNews(_state: GameState): void {
  // Wyciszone na ten moment — w skrzynce zostają tylko komunikaty krytyczne,
  // podsumowania kwartału, reklamacje oraz odpowiedzi na negocjacje.
}

export function addActionableNewsItem(
  state: GameState,
  item: Omit<NewsItem, 'read' | 'resolved'>
): void {
  const fullItem: NewsItem = {
    ...item,
    read: false,
    resolved: false,
  };
  state.news.unshift(fullItem);
  if (state.news.length > MAX_NEWS) state.news.pop();
}

export function processExpiredActions(state: GameState): void {
  for (const item of state.news) {
    if (item.resolved) continue;
    if (!item.choices) continue;
    if (item.expiresAtTurn === undefined) continue;
    if (state.turn < item.expiresAtTurn) continue;

    item.resolved = true;
    item.resolvedChoiceId = '__expired__';

    if (item.onExpireEffects) {
      applyEffects(state, item.onExpireEffects);
    }
  }
}

export function checkMafiaInvitation(state: GameState): void {
  if (state.year < 1990) return;
  if (state.phase !== 'chaos') return;
  if (state.ceo.inMafia) return;
  if (state.ceo.flags.includes('zdradzil_mafie')) return;
  if (state.company.reputation.opiniaMafia < MAFIA_INVITATION_THRESHOLD) return;

  const hasPending = state.news.some(
    n => n.id.startsWith('mafia_invitation_') && !n.resolved
  );
  if (hasPending) return;

  const refusedBefore =
    state.ceo.flags.includes('mafia_refused') ||
    state.ceo.flags.includes('mafia_ghosted');

  const lastTurn = state.ceo.lastMafiaInvitationTurn ?? -999;
  const gap = state.turn - lastTurn;
  const minGap = refusedBefore ? MAFIA_INVITATION_MIN_GAP_RETRY : MAFIA_INVITATION_MIN_GAP_FIRST;
  if (gap < minGap) return;

  const rng = makeRng(state.seed, state.turn * 17 + 5);
  const chance = refusedBefore ? MAFIA_INVITATION_RETRY_CHANCE : 1.0;
  if (rng.next() > chance) return;

  const isRetry = refusedBefore;
  addActionableNewsItem(state, {
    id: `mafia_invitation_${state.turn}`,
    turn: state.turn,
    year: state.year,
    quarter: state.quarter,
    headline: isRetry ? 'Kolejna propozycja' : 'Propozycja nie do odrzucenia',
    body: isRetry
      ? 'Mężczyzna w drogim garniturze znowu się zjawił. Tym razem pyta wprost, czy zmieniłeś zdanie.'
      : 'Do twojego biura przyszedł mężczyzna w drogim garniturze. Bez zapowiedzi. Mówi, że reprezentuje "ludzi, którzy mogą wiele". Proponuje współpracę.',
    category: 'custom',
    expiresAtTurn: state.turn + MAFIA_INVITATION_EXPIRES_IN,
    choices: [
      {
        id: 'accept',
        label: 'Wchodzę w to',
        description: 'Akceptujesz propozycję. Od teraz masz nowych partnerów.',
        effects: {
          joinMafia: true,
          reputation: { opiniaMafia: 10, opiniaPubliczna: -5 },
          flagsAdd: ['w_mafii'],
        },
      },
      {
        id: 'refuse',
        label: 'Odmawiam',
        description: 'Nie chcesz mieć z tym nic wspólnego. Ryzykujesz konsekwencje.',
        effects: {
          reputation: { opiniaMafia: -25 },
          flagsAdd: ['mafia_refused'],
        },
      },
    ],
    onExpireEffects: {
      reputation: { opiniaMafia: -10 },
      flagsAdd: ['mafia_ghosted'],
    },
  });

  state.ceo.lastMafiaInvitationTurn = state.turn;
}

export function checkTaxOfficeNotice(state: GameState): void {
  if (state.skarbowkaVisitTurn !== null) return;

  const allyCount = (state.competitors ?? []).filter(
    (c) => (c.status ?? 'active') === 'active' && c.isAlliedWithPlayer
  ).length;

  const worldMods = getWorldModifiers(state);
  const effectiveThreshold = Math.max(
    5,
    Math.min(75, SKARBOWKA_THRESHOLD - allyCount * 3 + worldMods.taxOfficeThresholdDelta)
  );
  if (state.company.reputation.opiniaSkarbowa >= effectiveThreshold) return;

  if (allyCount > 0) {
    const rng = makeRng(state.seed, state.turn * 29 + 11);
    const blockChance = Math.min(0.45, allyCount * 0.15);
    if (rng.next() < blockChance) return;
  }

  addActionableNewsItem(state, {
    id: `skarbowka_notice_${state.turn}`,
    turn: state.turn,
    year: state.year,
    quarter: state.quarter,
    headline: 'Wiadomość od księgowej',
    body: 'Panie prezesie, mamy problem. Urząd skarbowy coś węszy. Słyszałam, że szykują kontrolę. Mamy jakieś 3 kwartały, zanim się zjawią.',
    category: 'custom',
    expiresAtTurn: state.turn + SKARBOWKA_PREPARE_TURNS,
    choices: [
      {
        id: 'send_flowers',
        label: 'Wysyłasz kwiaty do urzędu',
        description: `Kosztuje ${FLOWERS_COST} PLN, ale może poprawić nastroje.`,
        effects: {
          stanKonta: -FLOWERS_COST,
          reputation: { opiniaSkarbowa: FLOWERS_BONUS },
        },
      },
      {
        id: 'ignore',
        label: 'Ignorujesz sprawę',
        description: 'Może jakoś to będzie.',
        effects: {
          reputation: { opiniaSkarbowa: -5 },
        },
      },
    ],
    onExpireEffects: {
      reputation: { opiniaSkarbowa: -10 },
    },
  });

  state.skarbowkaVisitTurn = state.turn + SKARBOWKA_PREPARE_TURNS;
}

export function checkEmployeeUnrest(state: GameState): void {
  const hasPending = state.news.some(n => n.id.startsWith('employee_demand_') && !n.resolved);
  if (hasPending) return;

  const hasWorkers = state.company.employees.bezUmowy > 0 || state.company.employees.zlecenie > 0;
  if (!hasWorkers) return;

  const isUnhappy = state.company.reputation.opiniaPracownicy < 40;
  const rng = makeRng(state.seed, state.turn * 11 + 4);
  const worldMods = getWorldModifiers(state);

  const chance = isUnhappy ? 1.0 : Math.min(0.85, 0.15 + worldMods.employeeUnrestChanceBonus);
  if (rng.next() > chance) return;

  addActionableNewsItem(state, {
    id: `employee_demand_${state.turn}`,
    turn: state.turn,
    year: state.year,
    quarter: state.quarter,
    headline: 'Niezadowolenie w firmie',
    body: 'Jeden z Twoich najlepszych pracowników przychodzi do Ciebie z ultimatum. "Pracuję tu na śmieciówce od miesięcy. Albo dostaję umowę o pracę, albo odchodzę."',
    category: 'custom',
    expiresAtTurn: state.turn + 2,
    choices: [
      {
        id: 'accept',
        label: 'Daję mu umowę o pracę',
        description: 'Zmieniasz formę zatrudnienia na UOP. Kosztuje to więcej, ale zyskujesz lojalność.',
        effects: {
          employeesDelta: { bezUmowy: -1, uop: 1 },
          reputation: { opiniaPracownicy: 15 },
        },
      },
      {
        id: 'refuse',
        label: 'Odmawiam',
        description: 'Wypadasz na chama. Pracownik odchodzi, a inni patrzą.',
        effects: {
          employeesDelta: { bezUmowy: -1 },
          reputation: { opiniaPracownicy: -20, opiniaPubliczna: -5 },
        },
      },
    ],
    onExpireEffects: {
      employeesDelta: { bezUmowy: -1 },
      reputation: { opiniaPracownicy: -10 },
    },
  });
}