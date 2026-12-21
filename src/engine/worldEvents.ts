import type {
  GameState,
  Party,
  TradeProductDefinition,
  WorldEvent,
  WorldEventType,
  WorldModifiers,
} from './types';
import { makeRng } from './rng';
import { MAX_NEWS } from './constants';
import { getCategoryIdsForActivities, getCompanyActivities } from './activityHelper';
import partiesData from '../data/parties.json';
import tradeData from '../data/trade_data.json';

export const MAX_ACTIVE_WORLD_EVENTS = 3;

const ALL_PARTIES = partiesData as Party[];

type Rng = ReturnType<typeof makeRng>;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function pushWorldNews(
  state: GameState,
  id: string,
  headline: string,
  body: string,
  category: 'economy' | 'party' = 'economy'
): void {
  state.news.unshift({
    id,
    turn: state.turn,
    year: state.year,
    quarter: state.quarter,
    headline,
    body,
    category,
    read: false,
  });
  if (state.news.length > MAX_NEWS) state.news.pop();
}

function getPlayerBranchTradeProducts(state: GameState): TradeProductDefinition[] {
  const acts = getCompanyActivities(state.company);
  const goodsAct =
    acts.find((id) => id.startsWith('handel_') || id.startsWith('prod_')) || state.company.activity;
  const catIds = getCategoryIdsForActivities([goodsAct]);
  const tradeRecord = tradeData as unknown as Record<
    string,
    { products?: TradeProductDefinition[] }
  >;

  const branch =
    tradeRecord[goodsAct] ||
    (catIds[0] ? tradeRecord[catIds[0]] : undefined) ||
    tradeRecord.default ||
    tradeRecord.handel_odziez;

  return (branch?.products ?? []).filter((p) => !p.isMysteryBag);
}

function pickProductsToBan(
  state: GameState,
  rng: Rng,
  count: number
): { ids: string[]; names: string[] } {
  const alreadyBanned = new Set(getWorldModifiers(state).bannedProductIds);
  const pool = getPlayerBranchTradeProducts(state).filter((p) => !alreadyBanned.has(p.id));
  if (pool.length === 0) return { ids: [], names: [] };

  const copy = [...pool];
  const ids: string[] = [];
  const names: string[] = [];

  for (let i = 0; i < count && copy.length > 0; i++) {
    const idx = rng.int(0, copy.length - 1);
    const picked = copy.splice(idx, 1)[0];
    ids.push(picked.id);
    names.push(picked.name);
  }

  return { ids, names };
}

/**
 * Zwraca skumulowane, bezpiecznie sklamrowane modyfikatory ze wszystkich aktywnych
 * zjawisk globalnych i ustaw rządowych. Bezpieczne także dla starszych zapisów bez activeWorldEvents.
 */
export function getWorldModifiers(state: Pick<GameState, 'activeWorldEvents'>): WorldModifiers {
  const events = Array.isArray(state.activeWorldEvents) ? state.activeWorldEvents : [];

  let demandMultiplier = 1;
  let productionPriceMultiplier = 1;
  let inflationTargetDelta = 0;
  let taxRateDelta = 0;
  let wageMultiplier = 1;
  let loanRateDelta = 0;
  let taxOfficePenaltyMultiplier = 1;
  let taxOfficeThresholdDelta = 0;
  let aiAggressionMultiplier = 1;
  let employeeUnrestChanceBonus = 0;
  const bannedSet = new Set<string>();

  for (const ev of events) {
    if (ev.bannedProductIds) {
      for (const id of ev.bannedProductIds) bannedSet.add(id);
    }

    switch (ev.type) {
      case 'hyperinflation':
        inflationTargetDelta += 35;
        break;
      case 'zero_demand':
        demandMultiplier *= 0.45;
        break;
      case 'mega_demand':
        demandMultiplier *= 1.65;
        break;
      case 'product_ban':
        break;
      case 'tax_crackdown':
        taxOfficePenaltyMultiplier *= 2.0;
        taxOfficeThresholdDelta += 10;
        break;
      case 'market_frenzy':
        aiAggressionMultiplier *= 2.0;
        break;
      case 'policy_social_tax':
        taxRateDelta += 0.06;
        wageMultiplier *= 1.15;
        demandMultiplier *= 1.3;
        break;
      case 'policy_state_control':
        taxOfficePenaltyMultiplier *= 1.5;
        taxOfficeThresholdDelta += 6;
        aiAggressionMultiplier *= 0.65;
        break;
      case 'policy_deregulation':
        taxRateDelta -= 0.06;
        taxOfficePenaltyMultiplier *= 0.6;
        aiAggressionMultiplier *= 1.75;
        employeeUnrestChanceBonus += 0.15;
        break;
      case 'policy_protectionism':
        productionPriceMultiplier *= 1.25;
        break;
      case 'policy_cooling':
        inflationTargetDelta -= 15;
        demandMultiplier *= 0.75;
        loanRateDelta += 0.025;
        break;
    }
  }

  return {
    demandMultiplier: Math.round(clamp(demandMultiplier, 0.3, 2.5) * 100) / 100,
    productionPriceMultiplier: Math.round(clamp(productionPriceMultiplier, 0.5, 2.0) * 100) / 100,
    inflationTargetDelta: clamp(inflationTargetDelta, -25, 55),
    taxRateDelta: Math.round(clamp(taxRateDelta, -0.1, 0.2) * 1000) / 1000,
    wageMultiplier: Math.round(clamp(wageMultiplier, 0.8, 1.5) * 100) / 100,
    loanRateDelta: Math.round(clamp(loanRateDelta, -0.02, 0.06) * 1000) / 1000,
    taxOfficePenaltyMultiplier: Math.round(clamp(taxOfficePenaltyMultiplier, 0.5, 3.0) * 100) / 100,
    taxOfficeThresholdDelta: clamp(taxOfficeThresholdDelta, -10, 20),
    aiAggressionMultiplier: Math.round(clamp(aiAggressionMultiplier, 0.5, 3.0) * 100) / 100,
    employeeUnrestChanceBonus: Math.round(clamp(employeeUnrestChanceBonus, 0, 0.35) * 100) / 100,
    bannedProductIds: Array.from(bannedSet),
  };
}

export function isProductBanned(
  state: Pick<GameState, 'activeWorldEvents'>,
  productId: string
): boolean {
  if (!productId) return false;
  return getWorldModifiers(state).bannedProductIds.includes(productId);
}

/** Zwraca krótki opis mechaniczny pojedynczego zjawiska (do tooltipa / podglądu w HUD). */
export function getWorldEventEffectSummary(ev: WorldEvent): string {
  switch (ev.type) {
    case 'hyperinflation':
      return 'Inflacja docelowa +35 p.p. — gotówka szybko traci wartość, towar i stare kredyty zyskują.';
    case 'zero_demand':
      return 'Popyt na rynku ×0.45 — ceny sprzedaży lecą na łeb, warto przeczekać lub skupić tanio towar.';
    case 'mega_demand':
      return 'Popyt na rynku ×1.65, kupcy mniej wybredni — świetny moment na upłynnienie magazynu.';
    case 'product_ban':
      return `Zakaz legalnego handlu: ${(ev.bannedProductNames ?? []).join(', ') || 'wybrane towary'}. Dostępne tylko bokiem; zysk na nich zależy od pleców w mafii.`;
    case 'tax_crackdown':
      return 'Kary Skarbówki za pracę na czarno ×2 i wyższe ryzyko kontroli (+10 do progu).';
    case 'market_frenzy':
      return 'Agresja firm AI ×2.0 — częstsze wojny biznesowe, zdrady i wrogie przejęcia w lidze.';
    case 'policy_social_tax':
      return 'Ustawa rządu: podatek +6 p.p., płace +15%, ale popyt konsumpcyjny ×1.30.';
    case 'policy_state_control':
      return 'Ustawa rządu: ostrzejsze kontrole Skarbówki (×1.5), ale rywale rzadziej wszczynają wojny (×0.65).';
    case 'policy_deregulation':
      return 'Ustawa rządu: podatek -6 p.p. i luźniejsza Skarbówka, ale agresja AI ×1.75 i częstsze żądania załogi.';
    case 'policy_protectionism':
      return `Ustawa rządu: cła/ban na ${(ev.bannedProductNames ?? []).join(', ') || 'wybrane towary'}, ale ceny zbytu krajowej produkcji +25%.`;
    case 'policy_cooling':
      return 'Ustawa rządu: inflacja -15 p.p., ale popyt ×0.75 i droższe nowe kredyty (+2.5 p.p./kw.).';
  }
}

function spawnMarketShock(state: GameState, rng: Rng): void {
  const active = state.activeWorldEvents!;
  const activeTypes = new Set(active.map((e) => e.type));

  // Szansa na przedłużenie trwającej hiperinflacji
  const existingHyper = active.find((e) => e.type === 'hyperinflation');
  if (existingHyper && existingHyper.turnsLeft < 9 && rng.next() < 0.08) {
    const extra = rng.int(2, 3);
    existingHyper.turnsLeft = Math.min(10, existingHyper.turnsLeft + extra);
    existingHyper.totalTurns += extra;
    pushWorldNews(
      state,
      `world_hyper_ext_${state.turn}`,
      '🔥 Hiperinflacja nie odpuszcza — kolejna fala drożyzny!',
      `Ceny w sklepach znowu zmieniają się z tygodnia na tydzień. Ekonomia zostaje w trybie hiperinflacji na kolejne +${extra} kw. (łącznie jeszcze ${existingHyper.turnsLeft} kw.).`,
      'economy'
    );
    return;
  }

  if (active.length >= MAX_ACTIVE_WORLD_EVENTS) return;
  if (rng.next() >= 0.24) return;

  const hasTrade = getCategoryIdsForActivities(getCompanyActivities(state.company)).includes('handel');
  const pool: Array<{ type: WorldEventType; weight: number }> = [];

  if (!activeTypes.has('hyperinflation')) {
    pool.push({ type: 'hyperinflation', weight: state.year <= 1994 ? 18 : 8 });
  }
  if (!activeTypes.has('zero_demand') && !activeTypes.has('mega_demand')) {
    pool.push({ type: 'zero_demand', weight: 14 });
    pool.push({ type: 'mega_demand', weight: 14 });
  }
  if (!activeTypes.has('product_ban') && hasTrade) {
    pool.push({ type: 'product_ban', weight: 15 });
  }
  if (!activeTypes.has('tax_crackdown')) {
    pool.push({ type: 'tax_crackdown', weight: 12 });
  }
  if (!activeTypes.has('market_frenzy')) {
    pool.push({ type: 'market_frenzy', weight: 15 });
  }

  if (pool.length === 0) return;

  const pickedType = rng.weighted(pool).type;
  let newEvent: WorldEvent | null = null;

  if (pickedType === 'hyperinflation') {
    const duration = rng.int(4, 8);
    newEvent = {
      id: `we_hyper_${state.turn}`,
      type: 'hyperinflation',
      kind: 'market',
      title: 'Fala hiperinflacji',
      badge: '🔥 Hiperinflacja',
      description:
        'Drukarki w mennicy pracują na trzy zmiany. Gotówka na koncie błyskawicznie traci siłę nabywczą, a ceny towarów i usług szaleją.',
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
    };
  } else if (pickedType === 'zero_demand') {
    const duration = rng.int(2, 3);
    newEvent = {
      id: `we_zero_dem_${state.turn}`,
      type: 'zero_demand',
      kind: 'market',
      title: 'Zapaść popytu',
      badge: '📉 Zapaść popytu',
      description:
        'Klienci zakręcili kurki z gotówką. Bazar świeci pustkami, hurtownie tną ceny, a sprzedaż na siłę kończy się bolesną stratą.',
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
    };
  } else if (pickedType === 'mega_demand') {
    const duration = rng.int(2, 3);
    newEvent = {
      id: `we_mega_dem_${state.turn}`,
      type: 'mega_demand',
      kind: 'market',
      title: 'Gorączka zakupów',
      badge: '🚀 Boom popytowy',
      description:
        'Ludzie rzucili się na sklepy i bazary, biorąc wszystko z półek jak leci. Marże wystrzeliły, a kupcy przymykają oko na jakość.',
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
    };
  } else if (pickedType === 'product_ban') {
    const banned = pickProductsToBan(state, rng, rng.int(1, 2));
    if (banned.ids.length === 0) return;
    const duration = rng.int(3, 5);
    newEvent = {
      id: `we_ban_${state.turn}`,
      type: 'product_ban',
      kind: 'market',
      title: 'Embargo i naloty celników',
      badge: `🚫 Ban: ${banned.names[0]}${banned.names.length > 1 ? ` +${banned.names.length - 1}` : ''}`,
      description: `Służby celne i PIH wzięły na celownik: ${banned.names.join(', ')}. Legalni dostawcy wycofali ten towar z cenników, a handel nim zszedł do podziemia.`,
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
      bannedProductIds: banned.ids,
      bannedProductNames: banned.names,
    };
  } else if (pickedType === 'tax_crackdown') {
    const duration = rng.int(2, 3);
    newEvent = {
      id: `we_tax_${state.turn}`,
      type: 'tax_crackdown',
      kind: 'market',
      title: 'Wielka kontrola fiskusa',
      badge: '🕵️ Nalot fiskusa',
      description:
        'Ministerstwo Finansów zarządziło ogólnopolską akcję trzepania ksiąg i umów. Praca na czarno ściąga teraz kontrolę dwa razy szybciej.',
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
    };
  } else if (pickedType === 'market_frenzy') {
    const duration = rng.int(3, 4);
    newEvent = {
      id: `we_frenzy_${state.turn}`,
      type: 'market_frenzy',
      kind: 'market',
      title: 'Wojenna gorączka na rynku',
      badge: '⚔️ Wojna w branży',
      description:
        'Na rynku skończyła się kurtuazja — zarządy spółek poszły na noże. Konkurenci masowo wypowiadają wojny i polują na słabszych rywali.',
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
    };
  }

  if (!newEvent) return;

  active.push(newEvent);
  pushWorldNews(
    state,
    `world_start_${newEvent.id}`,
    `${newEvent.badge}: ${newEvent.title}`,
    `${newEvent.description}\n\nSzacowany czas trwania: ${newEvent.turnsLeft} kw. (${getWorldEventEffectSummary(newEvent)})`,
    'economy'
  );
}

function spawnRadicalPolicy(state: GameState, rng: Rng): void {
  const active = state.activeWorldEvents!;
  if (state.year < 1990) return;
  if (active.length >= MAX_ACTIVE_WORLD_EVENTS) return;
  if (active.some((e) => e.kind === 'policy')) return;

  const premierId = state.politics?.premierId;
  if (!premierId) return;

  const premierParty =
    state.politics.parties?.find((p) => p.id === premierId) ??
    ALL_PARTIES.find((p) => p.id === premierId);
  if (!premierParty) return;

  // ~16% szansy na kwartał, że rząd przeforsuje radykalny pakiet ustaw
  if (rng.next() >= 0.16) return;

  const hasTrade = getCategoryIdsForActivities(getCompanyActivities(state.company)).includes('handel');
  const pool: Array<{ type: WorldEventType; weight: number }> = [];

  if (premierParty.ideology === 'radical_left' || premierParty.ideology === 'moderate_left') {
    pool.push({ type: 'policy_social_tax', weight: 60 });
    pool.push({ type: 'policy_state_control', weight: 40 });
  } else if (premierParty.ideology === 'radical_right') {
    pool.push({ type: 'policy_deregulation', weight: 55 });
    pool.push({ type: 'policy_protectionism', weight: hasTrade ? 45 : 20 });
  } else if (premierParty.ideology === 'moderate_right') {
    pool.push({ type: 'policy_protectionism', weight: hasTrade ? 50 : 25 });
    pool.push({ type: 'policy_deregulation', weight: 30 });
    pool.push({ type: 'policy_cooling', weight: 20 });
  } else {
    pool.push({ type: 'policy_cooling', weight: 55 });
    pool.push({ type: 'policy_deregulation', weight: 25 });
    pool.push({ type: 'policy_state_control', weight: 20 });
  }

  // Przy wysokiej inflacji rząd chętniej odpala plan schładzania
  if ((state.macroStats?.inflationRate ?? 0) >= 25 && !pool.some((x) => x.type === 'policy_cooling')) {
    pool.push({ type: 'policy_cooling', weight: 30 });
  }

  const pickedType = rng.weighted(pool).type;

  // Kohabitacja: prezydent spoza koalicji może zawetować ustawę lub wymusić jej skrócenie
  const president = state.politics.president;
  const isCohabitation = Boolean(
    president?.partyId && !state.politics.rulingCoalition.includes(president.partyId)
  );

  let duration = rng.int(4, 6);
  let cohabitationNote = '';

  if (isCohabitation) {
    const vetoRoll = rng.next();
    if (vetoRoll < 0.35) {
      pushWorldNews(
        state,
        `world_policy_veto_${state.turn}`,
        `🏛️ Prezydent ${president!.name} zawetował radykalną ustawę rządu!`,
        `Rząd ${premierParty.name} próbował przeforsować ostry pakiet zmian gospodarczych, ale prezydent z przeciwnego obozu zablokował ustawę. Na razie zasady rynku zostają bez zmian.`,
        'party'
      );
      return;
    }
    if (vetoRoll < 0.6) {
      duration = Math.max(2, Math.floor(duration / 2));
      cohabitationNote = ` Po sporze z prezydentem (${president!.name}) ustawę wprowadzono w okrojonej wersji na ${duration} kw.`;
    }
  }

  let policyEvent: WorldEvent | null = null;

  if (pickedType === 'policy_social_tax') {
    policyEvent = {
      id: `we_pol_soc_${state.turn}`,
      type: 'policy_social_tax',
      kind: 'policy',
      title: 'Program Socjalny + Domiar',
      badge: '🏛️ Socjal + Domiar',
      description: `Rząd (${premierParty.name}) podniósł podatki i płace minimalne, pompując gotówkę w konsumpcję.${cohabitationNote}`,
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
      partyId: premierParty.id,
    };
  } else if (pickedType === 'policy_state_control') {
    policyEvent = {
      id: `we_pol_ctrl_${state.turn}`,
      type: 'policy_state_control',
      kind: 'policy',
      title: 'Kontrola Państwowa',
      badge: '🏛️ Kontrola Państwa',
      description: `Rząd (${premierParty.name}) dokręcił śrubę kontrolom skarbowym, ale przyhamował wrogie przejęcia i wojny firmowe.${cohabitationNote}`,
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
      partyId: premierParty.id,
    };
  } else if (pickedType === 'policy_deregulation') {
    policyEvent = {
      id: `we_pol_dereg_${state.turn}`,
      type: 'policy_deregulation',
      kind: 'policy',
      title: 'Dziki Kapitalizm (Deregulacja)',
      badge: '🏛️ Deregulacja',
      description: `Rząd (${premierParty.name}) ściął podatki i poluzował fiskusa. Rynek zamienił się w Dziki Zachód — rywale rzucają się na siebie, a pracownicy wrą.${cohabitationNote}`,
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
      partyId: premierParty.id,
    };
  } else if (pickedType === 'policy_protectionism') {
    const banned = hasTrade ? pickProductsToBan(state, rng, rng.int(1, 2)) : { ids: [], names: [] };
    policyEvent = {
      id: `we_pol_prot_${state.turn}`,
      type: 'policy_protectionism',
      kind: 'policy',
      title: 'Cła Zaporowe i Ochrona Rynku',
      badge: '🏛️ Cła zaporowe',
      description: `Rząd (${premierParty.name}) wprowadził bariery celne${banned.names.length > 0 ? ` uderzające w: ${banned.names.join(', ')}` : ''}, jednocześnie wspierając ceny krajowej produkcji (+25%).${cohabitationNote}`,
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
      bannedProductIds: banned.ids,
      bannedProductNames: banned.names,
      partyId: premierParty.id,
    };
  } else if (pickedType === 'policy_cooling') {
    policyEvent = {
      id: `we_pol_cool_${state.turn}`,
      type: 'policy_cooling',
      kind: 'policy',
      title: 'Schładzanie Gospodarki',
      badge: '🏛️ Schładzanie',
      description: `Rząd (${premierParty.name}) i bank centralny zdusiły inflację kosztem popytu i droższych kredytów.${cohabitationNote}`,
      startedTurn: state.turn,
      turnsLeft: duration,
      totalTurns: duration,
      partyId: premierParty.id,
    };
  }

  if (!policyEvent) return;

  active.push(policyEvent);
  pushWorldNews(
    state,
    `world_policy_${policyEvent.id}`,
    `${policyEvent.badge}: Sejm przegłosował "${policyEvent.title}"`,
    `${policyEvent.description}\n\nCzas obowiązywania: ${policyEvent.turnsLeft} kw. (${getWorldEventEffectSummary(policyEvent)})`,
    'party'
  );
}

/**
 * Aktualizuje aktywne zjawiska globalne i politykę rządu na początku tury:
 * odlicza czas, wygasza stare i deterministycznie losuje nowe szoki.
 */
export function tickWorldEvents(state: GameState): void {
  if (!Array.isArray(state.activeWorldEvents)) {
    state.activeWorldEvents = [];
  }

  const remaining: WorldEvent[] = [];
  for (const ev of state.activeWorldEvents) {
    const nextLeft = ev.turnsLeft - 1;
    if (nextLeft > 0) {
      remaining.push({ ...ev, turnsLeft: nextLeft });
    } else {
      pushWorldNews(
        state,
        `world_end_${ev.id}_${state.turn}`,
        `Zakończyło się: ${ev.title}`,
        `Zjawisko "${ev.title}" wygasło — rynek wraca pod tym względem do normy.`,
        ev.kind === 'policy' ? 'party' : 'economy'
      );
    }
  }
  state.activeWorldEvents = remaining;

  if (state.turn < 3) return;

  const marketRng = makeRng(`${state.seed}:world-market`, state.turn * 47 + 13);
  spawnMarketShock(state, marketRng);

  const policyRng = makeRng(`${state.seed}:world-policy`, state.turn * 61 + 29);
  spawnRadicalPolicy(state, policyRng);
}