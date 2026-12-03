import type { Ideology, Difficulty, PartySize, CompanySize, ContractType, ScoutType } from './types';

export const REPUTATION_WEIGHTS = {
  branza: 0.15,
  opiniaPubliczna: 0.30,
  opiniaPracownicy: 0.10,
  opiniaBranza: 0.10,
  opiniaMafia: 0.10,
  opiniaMedia: 0.10,
  opiniaPolitycy: 0.15,
} as const;

export const COALITION_RULES: Record<Ideology, Ideology[]> = {
  radical_left:   ['moderate_left', 'radical_right'],
  moderate_left:  ['center', 'radical_left'],
  center:         ['moderate_left', 'moderate_right'],
  moderate_right: ['center', 'radical_right'],
  radical_right:  ['moderate_right', 'radical_left'],
};

export const PARTY_SIZE_WEIGHT: Record<PartySize, number> = {
  very_small: 0.03,
  small: 0.06,
  medium: 0.12,
  large: 0.22,
  very_large: 0.35,
};

export const DIFFICULTY_CONFIG: Record<Difficulty, {
  startingCash: number;
  startingRep: number;
  eventBias: number;
}> = {
  easy:   { startingCash: 250_000, startingRep: 55, eventBias:  0.20 },
  medium: { startingCash: 120_000, startingRep: 50, eventBias:  0.00 },
  hard:   { startingCash:  40_000, startingRep: 40, eventBias: -0.20 },
};

export const MAFIA_PUBLIC_THRESHOLD = 70;

export const PARTY_INFLUENCE_WEIGHTS = {
  bothPresidentAndPremier: 1.0,
  onlyPresident:           0.4,
  onlyPremier:             0.7,
  opposition:              0.1,
};

export const MAX_PARTY_SWITCHES_PER_PHASE = 3;
export const ACTIVITY_CHANGE_COOLDOWN = 2;
export const BANKRUPT_GRACE_TURNS = 2;
export const BANKRUPT_EMERGENCY_LOAN = {
  amount: 50_000,
  interestRate: 0.15,
  quartersLeft: 8,
};

export const DIFFICULTY_DESCRIPTIONS: Record<Difficulty, { title: string; description: string }> = {
  easy: {
    title: 'Łatwy',
    description: 'Dziecko prywatnego przedsiębiorcy z PRL. Startujesz z dużym kapitałem i znajomościami.',
  },
  medium: {
    title: 'Średni',
    description: 'Zostajesz zwolniony po latach w zakładzie i postanawiasz zainwestować odprawę we własną firmę.',
  },
  hard: {
    title: 'Trudny',
    description: 'Pochodzisz z biednej robotniczej rodziny. Twoja matka oddaje ci ostatnie dolary wysłane przez ojca pracującego w USA, byś mógł zacząć nowe życie w wielkim mieście.',
  },
};

export const COMPANY_SIZE_CONFIG: Record<CompanySize, {
  label: string;
  requiredWorkers: number;
  cashMultiplier: number;
  warehouseCapacity: number;
  startingEmployees: { bezUmowy: number; zlecenie: number; uop: number };
}> = {
  micro:       { label: 'Mikro',        requiredWorkers: 0,   cashMultiplier: 1.0,  warehouseCapacity: 50,     startingEmployees: { bezUmowy: 0, zlecenie: 0,   uop: 0 } },
  small:       { label: 'Mała',         requiredWorkers: 5,   cashMultiplier: 1.5,  warehouseCapacity: 150,    startingEmployees: { bezUmowy: 0, zlecenie: 3,   uop: 0 } },
  medium:      { label: 'Średnia',      requiredWorkers: 15,  cashMultiplier: 2.2,  warehouseCapacity: 500,    startingEmployees: { bezUmowy: 0, zlecenie: 7,   uop: 3 } },
  large:       { label: 'Duża',         requiredWorkers: 50,  cashMultiplier: 4.0,  warehouseCapacity: 1500,   startingEmployees: { bezUmowy: 0, zlecenie: 30,  uop: 20 } },
  very_large:  { label: 'Bardzo duża',  requiredWorkers: 150, cashMultiplier: 8.0,  warehouseCapacity: 5000,   startingEmployees: { bezUmowy: 0, zlecenie: 100, uop: 50 } },
  corporation: { label: 'Korporacja',   requiredWorkers: 500, cashMultiplier: 15.0, warehouseCapacity: 20000,  startingEmployees: { bezUmowy: 0, zlecenie: 300, uop: 200 } },
};

export const COMPANY_EXPANSION_CONFIG: Record<CompanySize, { cost: number; repBonus: number; repPenalty: number }> = {
  micro:       { cost: 0,         repBonus: 0,  repPenalty: -10 },
  small:       { cost: 50_000,    repBonus: 5,  repPenalty: -15 },
  medium:      { cost: 150_000,   repBonus: 10, repPenalty: -20 },
  large:       { cost: 500_000,   repBonus: 15, repPenalty: -25 },
  very_large:  { cost: 1_500_000, repBonus: 20, repPenalty: -30 },
  corporation: { cost: 5_000_000, repBonus: 25, repPenalty: -35 },
};

export const BRANCH_COST = 250_000;
export const PSL_AVAILABILITY_CHANCE = 0.67;
export const BELOW_REQUIRED_WORKERS_PENALTY = 2;

export const WORKER_CONFIG: Record<ContractType, {
  label: string;
  wage: number;
  revenue: number;
  severance: number;
  reputationImpact: number;
}> = {
  bezUmowy: {
    label: 'Bez umowy',
    wage: 1500,
    revenue: 4000,
    severance: 0,
    reputationImpact: -0.5,
  },
  zlecenie: {
    label: 'Umowa zlecenie',
    wage: 2500,
    revenue: 6500,
    severance: 0,
    reputationImpact: 0,
  },
  uop: {
    label: 'Umowa o pracę',
    wage: 4500,
    revenue: 10000,
    severance: 8000,
    reputationImpact: 1,
  },
};

export const TRADE_OFFER_LIMITS = {
  baseSuppliers: 3,
  baseProductsPerSupplier: 3,
  baseBuyers: 3,
  basePriceInquiries: 2,
  inquiriesPerJuniorAnalyst: 2,
  maxSalesScouts: 5,
  maxProductScouts: 5,
  maxBuyerScouts: 5,
  maxJuniorAnalysts: 3,
  maxSeniorAnalysts: 3,
} as const;

export const SCOUT_CONFIG: Record<ScoutType, {
  label: string;
  description: string;
  wage: number;
  maxCount: number;
  group: 'scout' | 'analyst';
}> = {
  sales: {
    label: 'Scout sprzedażowy',
    description: 'Zwiększa liczbę losowanych sprzedawców (dostawców) w turze o +1.',
    wage: 3500,
    maxCount: TRADE_OFFER_LIMITS.maxSalesScouts,
    group: 'scout',
  },
  product: {
    label: 'Scout produktowy',
    description: 'Zwiększa liczbę losowanych produktów u każdego sprzedawcy w turze o +1.',
    wage: 3500,
    maxCount: TRADE_OFFER_LIMITS.maxProductScouts,
    group: 'scout',
  },
  buyers: {
    label: 'Scout kupców',
    description: 'Zwiększa liczbę losowanych potencjalnych kupców (odbiorców) w turze o +1.',
    wage: 3500,
    maxCount: TRADE_OFFER_LIMITS.maxBuyerScouts,
    group: 'scout',
  },
  juniorAnalyst: {
    label: 'Młodszy analityk finansowy',
    description: 'Zwiększa limit zapytań o dokładną cenę u kupców o +2 na turę (bazowo 2/turę).',
    wage: 4200,
    maxCount: TRADE_OFFER_LIMITS.maxJuniorAnalysts,
    group: 'analyst',
  },
  seniorAnalyst: {
    label: 'Starszy analityk finansowy',
    description: 'Znacznie zawęża orientacyjne widełki cenowe u wszystkich kupców (każdy tnie rozrzut o ~45%).',
    wage: 6800,
    maxCount: TRADE_OFFER_LIMITS.maxSeniorAnalysts,
    group: 'analyst',
  },
};

export const RUMOR_TEMPLATES = [
  'Coraz głośniej mówi się o: {topic}',
  'Anonimowe źródła donoszą: {topic}',
  'Pogłoski z kuluarów: {topic}',
  'Czego można się spodziewać? Wszyscy mówią o: {topic}',
  'Nieoficjalnie: {topic}',
];

export const MAX_NEWS = 120;

export const FAKE_RUMORS = [
  'Mówi się o wielkiej fuzji na rynku, ale nikt nie zna szczegółów.',
  'Krążą słuchy o nowym podatku, który ma wejść od przyszłego roku.',
  'Podobno szykuje się zmiana na stanowisku ministra finansów.',
  'Ktoś widział prominentnego polityka w twojej dzielnicy. Plotka?',
  'Mówi się o dziwnych ruchach kapitałowych wśród lokalnych biznesmenów.',
  'Nieoficjalnie: możliwa zmiana zasad przetargów publicznych.',
  'Słychać o tajemniczej spółce, która skupuje grunty w okolicy.',
  'Coraz głośniej o możliwych strajkach w przemyśle ciężkim.',
  'Gazety spekulują o dymisji w rządzie. Nikt nie potwierdza.',
  'Plotka: banki rozważają zaostrzenie polityki kredytowej.',
];

export const MISLEADING_RUMOR_CHANCE = 0.30;

export const CANDIDATE_FIRST_NAMES = [
  'Jan', 'Piotr', 'Andrzej', 'Marek', 'Krzysztof', 'Tomasz',
  'Paweł', 'Michał', 'Grzegorz', 'Rafał', 'Wojciech', 'Zbigniew',
  'Anna', 'Maria', 'Katarzyna', 'Ewa', 'Joanna', 'Małgorzata',
];

export const CANDIDATE_LAST_NAMES = [
  'Kowalski', 'Nowak', 'Wiśniewski', 'Wójcik', 'Kamiński',
  'Lewandowski', 'Zieliński', 'Szymański', 'Woźniak', 'Dąbrowski',
  'Kozłowski', 'Jankowski', 'Mazur', 'Krawczyk', 'Piotrowski', 'Grabowski',
];

export const MAFIA_INVITATION_THRESHOLD = 75;
export const MAFIA_INVITATION_MIN_GAP_FIRST = 4;
export const MAFIA_INVITATION_MIN_GAP_RETRY = 16;
export const MAFIA_INVITATION_RETRY_CHANCE = 0.3;
export const MAFIA_INVITATION_EXPIRES_IN = 3;
export const SKARBOWKA_THRESHOLD = 30;
export const SKARBOWKA_PREPARE_TURNS = 3;
export const SKARBOWKA_DECAY_BEZ_UMOWY = -2;
export const SKARBOWKA_DECAY_ZLECENIE = -0.5;
export const SKARBOWKA_GAIN_UOP = 1;
export const FLOWERS_COST = 5000;
export const FLOWERS_BONUS = 15;
export const COMBAT_SKARBOWKA_PLAYER_HP = 100;
export const COMBAT_SKARBOWKA_ENEMY_HP = 100;
export const COMBAT_MAX_ROUNDS = 10;
export const ACCOUNTANT_COST = 3000;
export const ACCOUNTANT_BONUS = 3;
export const ELECTION_YEARS = [1989, 1991, 1993, 1997, 2001, 2005, 2007, 2011, 2015, 2019, 2023, 2027];