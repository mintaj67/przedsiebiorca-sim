import type { GameState, Difficulty, Activity, CompanySize, Party } from './types';
import { DIFFICULTY_CONFIG, COMPANY_SIZE_CONFIG, PSL_AVAILABILITY_CHANCE } from './constants';
import { computeStartingActivityStats } from './activityHelper';
import { matchesConditions } from './events';
import { recomputeReputation } from './reputation';
import { makeRng } from './rng';
import {
  INITIAL_INFLATION_RATE,
  INITIAL_PRICE_INDEX,
  createEmptyWplywy,
  createEmptyWydatki,
} from './economy';
import activitiesData from '../data/activities.json';
import partiesData from '../data/parties.json';
import { generateCompetitors, getCategoryKey, INTERACTIONS_PER_TURN } from './competition';
import { getStarterProductionResources } from './productionHelper';

export function createInitialState(opts: {
  seed: string;
  difficulty: Difficulty;
  inPZPR: boolean;
  activity: string;
  activities?: string[];
  companyName: string;
  suffix: string;
  usePrefix?: boolean;
  size: CompanySize;
}): GameState {
  const { startingCash, startingRep } = DIFFICULTY_CONFIG[opts.difficulty];
  const sizeCfg = COMPANY_SIZE_CONFIG[opts.size];

  const parsedFromActivity = opts.activity.includes(',')
    ? opts.activity.split(',').filter(Boolean)
    : [opts.activity];

  const selectedActivities =
    opts.activities && opts.activities.length > 0 ? opts.activities : parsedFromActivity;

  const primaryActivity = selectedActivities[0] ?? opts.activity;
  const { branza, mafia } = computeStartingActivityStats(selectedActivities);

  const cash = Math.round(startingCash * sizeCfg.cashMultiplier * INITIAL_PRICE_INDEX);
  const rng = makeRng(opts.seed, 999);
  const pslAvailable = rng.next() < PSL_AVAILABILITY_CHANCE;
  const competitionCategory = getCategoryKey(selectedActivities);

  const state: GameState = {
    schemaVersion: 1,
    seed: opts.seed,
    turn: 0,
    year: 1989,
    quarter: 1,
    phase: 'chaos',
    difficulty: opts.difficulty,
    pace: 'quarter',
    denominated: false,

    ceo: {
      party: opts.inPZPR ? 'PZPR' : 'none',
      currentPartyId: null,
      inMafia: false,
      partySwitchesByPhase: { chaos: 0, duopol: 0, invasion: 0 },
      flags: [],
      lastMafiaInvitationTurn: null,
    },

    company: {
      name: opts.companyName,
      suffix: opts.suffix,
      usePrefix: opts.usePrefix ?? true,
      size: opts.size,
      legalForm: 'cywilna',
      activity: primaryActivity,
      activities: selectedActivities,
      employees: { ...sizeCfg.startingEmployees },
      scouts: { sales: 0, product: 0 },
      hasAccountant: false,
      inventory: [],
      ownedTools: ['tool_basic'],
      finances: {
        stanKonta: cash,
        wplywy: createEmptyWplywy(),
        wydatki: createEmptyWydatki(),
        history: [],
      },
      reputation: {
        branza,
        opiniaPubliczna: startingRep,
        opiniaPracownicy: startingRep,
        opiniaBranza: startingRep,
        opiniaMafia: mafia,
        opiniaMedia: 50,
        opiniaPolitycy: opts.inPZPR ? 60 : 40,
        opiniaSkarbowa: 50,
        bazowaDokladnosc: 50,
        dokladnoscPrzewidywan: 50,
        ogolna: 50,
      },
      loans: [],
      lastActivityChangeTurn: -999,
      branches: 0,
      resources: getStarterProductionResources(selectedActivities),
      warehouseCapacity: sizeCfg.warehouseCapacity,
      externalEquity: [],
      parentCompanyId: null,
      parentDispleasure: 0,
    },

    politics: {
      parties: [],
      president: {
        id: 'wroniecki_1989',
        name: 'Włodzimierz Wroniecki',
        partyId: null,
        termStart: 1989,
        termEnd: 1990,
      },
      premierId: null,
      rulingCoalition: [],
      lastElection: null,
      nextParliamentaryElection: 1991,
      nextPresidentialElection: 1990,
      pslAvailable,
      partySchedule: generatePartySchedule(opts.seed),
    },

    pendingEvents: [],
    currentActivities: [],
    history: [],
    bankruptWarningTurns: 0,
    lastChoiceResult: null,
    chosenActivityThisTurn: null,
    lastElectionResult: null,
    lastPresidentialResult: null,
    skarbowkaVisitTurn: null,
    activeCombat: null,
    activeChase: null,
    news: [],
    showIntro: true,
    profitabilityScore: 50,
    profitabilityTrend: 'neutral',
    gameOver: null,
    pendingSales: [],
    pendingComplaints: [],
    pendingHires: [],
    pendingScoutHires: [],
    scheduledWhiteRaven: null,
    activeServiceIds: [],
    turnActions: [],
    productionWorkersUsedThisTurn: 0,
    productionOfferPurchasedThisTurn: {},
    tradeBoughtThisTurn: 0,
    tradeSoldThisTurn: 0,
    tradeOfferPurchasedThisTurn: {},
    interactionPoints: INTERACTIONS_PER_TURN,

    competitors: generateCompetitors(competitionCategory, 1989, opts.seed),
    competitionCategory,
    playerPrev: null,
    activeWars: [],
    tributes: [],
    pendingWarResolution: null,

    macroStats: {
      unemployment: 10,
      development: 40,
      inflationRate: INITIAL_INFLATION_RATE,
      priceIndex: INITIAL_PRICE_INDEX,
    },
  };

  state.company.reputation = recomputeReputation(state);
  return state;
}

export function getEligibleActivities(state: GameState): string[] {
  const all = activitiesData as unknown as Activity[];
  const eligible = all.filter(a => matchesConditions(state, a.conditions));
  const rng = makeRng(state.seed, state.turn * 7 + 3);
  return eligible
    .sort(() => rng.next() - 0.5)
    .slice(0, 3)
    .map(a => a.id);
}

function generatePartySchedule(seed: string): Record<string, { from: number; to: number }> {
  const rng = makeRng(seed, 12345);
  const schedule: Record<string, { from: number; to: number }> = {};
  for (const p of (partiesData as Party[])) {
    if (p.isPSL) {
      schedule[p.id] = { from: 1989, to: 9999 };
    } else {
      const fromShift = rng.int(-2, 2);
      const toShift = p.activeTo >= 9000 ? 0 : rng.int(-2, 2);
      schedule[p.id] = {
        from: p.activeFrom + fromShift,
        to: p.activeTo >= 9000 ? 9999 : p.activeTo + toShift,
      };
    }
  }
  return schedule;
}