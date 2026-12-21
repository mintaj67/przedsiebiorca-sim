import type {
  GameState,
  TradeBuyer,
  TradeSupplier,
  TradeProductOffer,
  SellFraudMethod,
  SellFraudExcuseId,
  PendingSellFraud,
  BuyFraudMethod,
  BuyFraudExcuseId,
  PendingBuyFraud,
} from './types';
import { makeRng } from './rng';
import { recomputeReputation } from './reputation';
import { formatMoney } from './currency';
import { MAX_NEWS, COMPANY_SIZE_CONFIG } from './constants';
import { recordTurnAction } from './actions';
import { getAllianceTradeDiscount } from './competition';
import {
  getRemainingTradeSellLimit,
  getRemainingTradeBuyLimit,
  getRemainingOfferStock,
} from './tradeHelper';

const clamp = (x: number) => Math.max(0, Math.min(100, x));
const SILENT_IGNORE_CHANCE = 0.15;

export interface FraudExcuseOption {
  id: SellFraudExcuseId;
  label: string;
  hint: string;
}

export interface BuyFraudExcuseOption {
  id: BuyFraudExcuseId;
  label: string;
  hint: string;
}

export const FRAUD_EXCUSE_OPTIONS: Record<'nothing' | 'newspapers', FraudExcuseOption[]> = {
  nothing: [
    {
      id: 'blame_post',
      label: '📮 Obwiń pocztę',
      hint: 'Klasyka gatunku — paczka zaginęła w transporcie.',
    },
    {
      id: 'wrong_address',
      label: '📍 Powiedz, że pomyliłeś adres',
      hint: 'Szansa na wyjście z twarzą lub prośbę o ponowną wysyłkę.',
    },
    {
      id: 'already_arrived',
      label: '📦 Powiedz, że paczka już dotarła i niech sprawdzą raz jeszcze',
      hint: 'Bardzo mała szansa powodzenia, wysokie ryzyko kompromitacji.',
    },
    {
      id: 'dog_ate',
      label: '🐕 Odpowiedz, że pies zjadł przesyłkę',
      hint: 'Absurdalna wymówka — prawie na pewno się nie nabiorą.',
    },
  ],
  newspapers: [
    {
      id: 'bad_condition',
      label: '🧾 Poinformuj, że towar był w złym stanie i nie można go było wysłać',
      hint: 'Przy powodzeniu zyskujesz nawet drobny plus do reputacji.',
    },
    {
      id: 'mistake',
      label: '🤦 Powiedz, że doszło do pomyłki na magazynie',
      hint: 'Standardowe tłumaczenie z umiarkowaną szansą powodzenia.',
    },
    {
      id: 'valuable_newspapers',
      label: '📰 Powiedz, że te gazety za ileś lat będą warte więcej niż towar',
      hint: 'Bardzo niska szansa powodzenia — wpadka mocno zaboli.',
    },
  ],
};

export const BUY_FRAUD_EXCUSE_OPTIONS: Record<'fake_transfer' | 'newspapers', BuyFraudExcuseOption[]> = {
  fake_transfer: [
    {
      id: 'blame_bank',
      label: '🏦 Obwiń bank / pocztę za zaginiony przelew',
      hint: 'Pieniądze rzekomo utknęły w księgowości bankowej.',
    },
    {
      id: 'wrong_account',
      label: '🔢 Powiedz, że pomyliłeś numer konta',
      hint: 'Szansa na wyrozumiałość lub prośbę o ponowny przelew.',
    },
    {
      id: 'already_paid',
      label: '💵 Powiedz, że już zapłaciłeś i niech sprawdzą jeszcze raz',
      hint: 'Bardzo ryzykowny blef — prawie na pewno się nie nabiorą.',
    },
    {
      id: 'dog_ate_cash',
      label: '🐕 Odpowiedz, że pies zjadł gotówkę przeznaczoną na zapłatę',
      hint: 'Absurdalna wymówka z minimalną szansą powodzenia.',
    },
  ],
  newspapers: [
    {
      id: 'bank_error',
      label: '🏦 Powiedz, że w banku wydali Ci taką zapieczętowaną kopertę',
      hint: 'Przy powodzeniu wychodzisz na ofiarę bankowego przekrętu.',
    },
    {
      id: 'mistake_envelope',
      label: '🤦 Powiedz, że pomyliłeś koperty na biurku',
      hint: 'Standardowe tłumaczenie z umiarkowaną szansą powodzenia.',
    },
    {
      id: 'valuable_newspapers_buy',
      label: '📰 Powiedz, że te gazety za ileś lat będą warte więcej niż ta gotówka',
      hint: 'Bardzo niska szansa powodzenia — wpadka mocno zaboli.',
    },
  ],
};

interface ExcuseOutcomeConfig {
  successChance: number;
  neutralChance: number;
  successReplies: string[];
  neutralReplies: string[];
  failReplies: string[];
  repDropBranza: number;
  repDropPublic: number;
  compOpinionDrop: number;
  successRepBonus?: { branza: number; publiczna: number };
}

const EXCUSE_CONFIG: Record<SellFraudExcuseId, ExcuseOutcomeConfig> = {
  blame_post: {
    successChance: 0.35,
    neutralChance: 0.30,
    successReplies: [
      'Okej, rozumiemy to. Nienawidzimy gdy to się dzieje!',
      'Znowu kradną na tej poczcie...',
    ],
    neutralReplies: [
      'Macie tu adres jeszcze raz — wyślijcie drugą paczkę i sprawdźcie dobrze kwit.',
    ],
    failReplies: [
      'Ale my umawialiśmy się na odbiór osobisty!',
      'Czy myślicie, że jesteśmy aż tak głupi?',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
  },
  wrong_address: {
    successChance: 0.30,
    neutralChance: 0.40,
    successReplies: [
      'Ale z was są głuptasy! No nic....',
      'Zdarza się najlepszym',
    ],
    neutralReplies: ['Macie tu adres.'],
    failReplies: [
      'My umawialiśmy się na odbiór osobisty!',
      'Podawaliśmy wam nasz adres. Siedem razy. W tym tygodniu. Litości.',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
  },
  already_arrived: {
    successChance: 0.10,
    neutralChance: 0.15,
    successReplies: ['Dobra, może faktycznie gdzieś się zawieruszyła'],
    neutralReplies: [
      'Nic nie przyszło. Macie tu adres — wyślijcie to porządnie, zanim się pokłócimy.',
    ],
    failReplies: [
      'Sprawdzaliśmy jakieś 66 razy, może nawet trochę więcej. Nie ze mną te numery',
      'Jesteś sprytny, ale głupi. Na szczęście ja jestem głupszy i się na to nie nabiorę.',
      'Zaraz sprawdzę... wyporność łba kogoś, kto myśli że się na to złapię',
    ],
    repDropBranza: 12,
    repDropPublic: 6,
    compOpinionDrop: 22,
  },
  dog_ate: {
    successChance: 0.08,
    neutralChance: 0.12,
    successReplies: ['Ehh, rozumiem... mój Murzyn też tak miał ostatnio'],
    neutralReplies: [
      'Nie chcę nawet wiedzieć, co to za pies. Macie tu adres, doślijcie nową partię.',
    ],
    failReplies: [
      'To najgłupsza wymówka jaką słyszałem w tym życiu.',
      'Niesamowite, że postanowiłeś to powiedzieć i uznać, że ktoś w to uwierzy',
      'Nie wierzę w to, że ty dajesz radę samodzielnie oddychać, a co dopiero prowadzić firmę',
    ],
    repDropBranza: 13,
    repDropPublic: 7,
    compOpinionDrop: 24,
  },
  bad_condition: {
    successChance: 0.35,
    neutralChance: 0.30,
    successReplies: [
      'Okej, rozumiemy to. Dziękujemy za informację i doceniamy szczerość. Fajnie, że w tej branży pełnej oszustów znalazł się ktoś uczciwy..',
    ],
    neutralReplies: [
      'Rozumiemy, ale kasa już poszła. Doślijcie normalny towar, jak tylko uzupełnicie magazyn.',
    ],
    failReplies: [
      'Wy se jaja robicie czy jak?',
      'Wy sami zaraz będziecie w złym stanie jak się nie ogarniecie',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
    successRepBonus: { branza: 2, publiczna: 1 },
  },
  mistake: {
    successChance: 0.35,
    neutralChance: 0.30,
    successReplies: [
      'Normalna sprawa. Błądzić rzecz ludzka',
      'Luz-bluz. Zdarza się najlepszym',
    ],
    neutralReplies: [
      'Każdemu się zdarza pomylić kartony. Wyślijcie właściwy towar i po sprawie.',
    ],
    failReplies: [
      'Moja żona miała na drugie pomyłka, a ty chyba masz tak na pierwsze, imbecylu!',
      'Jak wy dajecie radę tu funkcjonować fr xD Nie wiem co znaczy fr jak coś',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
  },
  valuable_newspapers: {
    successChance: 0.10,
    neutralChance: 0.15,
    successReplies: ['Brzmi wiarygodnie. Wrócimy za 10 lat'],
    neutralReplies: [
      'Ciekawa teoria inwestycyjna, ale wolelibyśmy jednak zamówiony towar. Doślijcie go.',
    ],
    failReplies: [
      'Te brednie? To są jakieś kpiny!',
      'Niedługo w tych gazetach będą o was pisać, cwaniaczki.',
    ],
    repDropBranza: 12,
    repDropPublic: 6,
    compOpinionDrop: 22,
  },
};

const BUY_EXCUSE_CONFIG: Record<BuyFraudExcuseId, ExcuseOutcomeConfig> = {
  blame_bank: {
    successChance: 0.35,
    neutralChance: 0.30,
    successReplies: [
      'Okej, rozumiemy to. W tym banku ciągle coś ginie!',
      'Znowu te kolejki i bałagan w kasie...',
    ],
    neutralReplies: [
      'Macie tu nasz rachunek jeszcze raz — uregulujcie tę fakturę i po temacie.',
    ],
    failReplies: [
      'Ale my umawialiśmy się na gotówkę do ręki!',
      'Czy myślicie, że jesteśmy aż tak głupi?',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
  },
  wrong_account: {
    successChance: 0.30,
    neutralChance: 0.40,
    successReplies: [
      'Ale z was są głuptasy! No nic....',
      'Zdarza się najlepszym',
    ],
    neutralReplies: ['Macie tu poprawny numer konta. Puśćcie przelew jeszcze raz.'],
    failReplies: [
      'My umawialiśmy się na płatność gotówką przy odbiorze!',
      'Podawaliśmy wam nasz numer konta. Siedem razy. W tym tygodniu. Litości.',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
  },
  already_paid: {
    successChance: 0.10,
    neutralChance: 0.15,
    successReplies: ['Dobra, może faktycznie księgowa gdzieś to źle zaksięgowała'],
    neutralReplies: [
      'Nic nie wpłynęło. Macie tu rachunek — zapłaćcie porządnie, zanim się pokłócimy.',
    ],
    failReplies: [
      'Sprawdzaliśmy wyciąg jakieś 66 razy, może nawet trochę więcej. Nie ze mną te numery',
      'Jesteś sprytny, ale głupi. Na szczęście ja jestem głupszy i się na to nie nabiorę.',
      'Zaraz sprawdzę... wyporność łba kogoś, kto myśli że się na to złapię',
    ],
    repDropBranza: 12,
    repDropPublic: 6,
    compOpinionDrop: 22,
  },
  dog_ate_cash: {
    successChance: 0.08,
    neutralChance: 0.12,
    successReplies: ['Ehh, rozumiem... mój Murzyn też kiedyś pogryzł wypłatę'],
    neutralReplies: [
      'Nie chcę nawet wiedzieć, co to za pies. Uregulujcie należność i zapomnijmy o sprawie.',
    ],
    failReplies: [
      'To najgłupsza wymówka jaką słyszałem w tym życiu.',
      'Niesamowite, że postanowiłeś to powiedzieć i uznać, że ktoś w to uwierzy',
      'Nie wierzę w to, że ty dajesz radę samodzielnie oddychać, a co dopiero prowadzić firmę',
    ],
    repDropBranza: 13,
    repDropPublic: 7,
    compOpinionDrop: 24,
  },
  bank_error: {
    successChance: 0.35,
    neutralChance: 0.30,
    successReplies: [
      'Okej, rozumiemy to. Dziękujemy za szczerość — te banki dziś nic nie pilnują. Fajnie, że chociaż wy się przyznaliście..',
    ],
    neutralReplies: [
      'Rozumiemy, ale towar już odebraliście. Zapłaćcie normalną gotówką i sprawa zamknięta.',
    ],
    failReplies: [
      'Wy se jaja robicie czy jak?',
      'Wy sami zaraz będziecie pocięci jak te gazety, jak się nie ogarniecie',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
    successRepBonus: { branza: 2, publiczna: 1 },
  },
  mistake_envelope: {
    successChance: 0.35,
    neutralChance: 0.30,
    successReplies: [
      'Normalna sprawa. Błądzić rzecz ludzka',
      'Luz-bluz. Zdarza się najlepszym',
    ],
    neutralReplies: [
      'Każdemu się zdarza pomylić koperty. Prześlijcie właściwą kwotę i po sprawie.',
    ],
    failReplies: [
      'Moja żona miała na drugie pomyłka, a ty chyba masz tak na pierwsze, imbecylu!',
      'Jak wy dajecie radę tu funkcjonować fr xD Nie wiem co znaczy fr jak coś',
    ],
    repDropBranza: 10,
    repDropPublic: 5,
    compOpinionDrop: 18,
  },
  valuable_newspapers_buy: {
    successChance: 0.10,
    neutralChance: 0.15,
    successReplies: ['Brzmi wiarygodnie. Wrócimy za 10 lat'],
    neutralReplies: [
      'Ciekawa teoria inwestycyjna, ale wolelibyśmy jednak zwykłe pieniądze. Zapłaćcie.',
    ],
    failReplies: [
      'Te brednie? To są jakieś kpiny!',
      'Niedługo w tych gazetach będą o was pisać, cwaniaczki.',
    ],
    repDropBranza: 12,
    repDropPublic: 6,
    compOpinionDrop: 22,
  },
};

function adjustCompetitorOpinion(state: GameState, entityId: string, delta: number): void {
  if (!entityId.startsWith('comp_')) return;
  const compId = entityId.replace(/^comp_/, '');
  const comp = (state.competitors ?? []).find(c => c.id === compId);
  if (comp) {
    comp.opinionOfPlayer = clamp(comp.opinionOfPlayer + delta);
  }
}

// ============================================================================
// OSZUSTWA PO STRONIE SPRZEDAŻY
// ============================================================================

export function startSellFraud(
  state: GameState,
  buyer: TradeBuyer,
  resId: string,
  amount: number,
  offeredUnitPrice: number,
  productName: string,
  method: SellFraudMethod
): GameState {
  if (amount <= 0) return state;
  if (amount > getRemainingTradeSellLimit(state)) return state;
  if (method === 'horse_head' && !state.ceo.inMafia) return state;

  const fraudKey = `sell__${buyer.id}__${resId}`;
  if (state.fraudAttemptedThisTurn?.[fraudKey]) return state;

  const s = structuredClone(state);
  s.undoStack = [];
  if (!s.fraudAttemptedThisTurn) s.fraudAttemptedThisTurn = {};
  if (!Array.isArray(s.pendingSellFrauds)) s.pendingSellFrauds = [];

  const loot = Math.max(10, Math.round(offeredUnitPrice * amount));

  s.company.finances.stanKonta += loot;
  s.company.finances.wplywy.dofinansowaniaSzaraStrefa += loot;
  s.tradeSoldThisTurn = (s.tradeSoldThisTurn ?? 0) + amount;
  s.fraudAttemptedThisTurn[fraudKey] = 'pending';

  const fraudCase: PendingSellFraud = {
    id: `fraud_${s.turn}_${s.pendingSellFrauds.length}_${buyer.id}`,
    createdTurn: s.turn,
    method,
    buyerId: buyer.id,
    buyerName: buyer.name,
    buyerIsCompetitor: buyer.id.startsWith('comp_'),
    resId,
    productName,
    amount,
    lootAmount: loot,
    status: 'pending',
  };

  s.pendingSellFrauds.push(fraudCase);

  const methodLabel =
    method === 'nothing'
      ? 'nie wysłano żadnej paczki'
      : method === 'newspapers'
        ? 'wysłano paczkę z pociętymi gazetami'
        : 'wysłano głowę konia (mafia)';

  recordTurnAction(s, {
    icon: method === 'horse_head' ? '🐴' : '🎭',
    category: 'Oszustwo',
    text: `Pobrano ${formatMoney(loot, s)} od ${buyer.name} za ${amount} szt. „${productName}” (${methodLabel}).`,
    target: 'sell',
    canUndo: false,
  });

  return s;
}

export function resolvePendingSellFrauds(state: GameState): void {
  const list = state.pendingSellFrauds ?? [];
  if (list.length === 0) return;

  for (let i = 0; i < list.length; i++) {
    const fraud = list[i];
    if (fraud.status !== 'pending') continue;

    const rng = makeRng(`${state.seed}:sell-fraud-resolve:${fraud.id}`, state.turn * 59 + i * 17);

    if (fraud.method === 'horse_head') {
      const intimidated = rng.next() < 0.80;
      if (intimidated) {
        fraud.status = 'resolved_success';
        state.company.reputation.opiniaMafia = clamp(state.company.reputation.opiniaMafia + 3);
        state.company.reputation.opiniaPubliczna = clamp(state.company.reputation.opiniaPubliczna - 2);
        adjustCompetitorOpinion(state, fraud.buyerId, -10);
        state.company.reputation = recomputeReputation(state);

        state.news.unshift({
          id: `fraud_horse_ok_${state.turn}_${i}_${fraud.id}`,
          turn: state.turn,
          year: state.year,
          quarter: state.quarter,
          headline: `🐴 ${fraud.buyerName} nie zadaje żadnych pytań`,
          body: `Po otwarciu Twojej „specjalnej przesyłki” (${fraud.amount} szt. „${fraud.productName}”) z biura ${fraud.buyerName} przyszła krótka wiadomość: „Wszystko dotarło w najlepszym porządku. Dziękujemy. Nie będziemy już przeszkadzać.”\n\n(+3 opinia wśród mafii, -2 opinia publiczna)`,
          category: 'economy',
          read: false,
          resolved: true,
          fraudCaseId: fraud.id,
        });
      } else {
        fraud.status = 'resolved_fail';
        state.company.reputation.opiniaMafia = clamp(state.company.reputation.opiniaMafia + 2);
        state.company.reputation.opiniaBranza = clamp(state.company.reputation.opiniaBranza - 8);
        state.company.reputation.opiniaPubliczna = clamp(state.company.reputation.opiniaPubliczna - 8);
        state.company.reputation.opiniaSkarbowa = clamp(state.company.reputation.opiniaSkarbowa - 5);
        adjustCompetitorOpinion(state, fraud.buyerId, -30);
        state.company.reputation = recomputeReputation(state);

        state.news.unshift({
          id: `fraud_horse_leak_${state.turn}_${i}_${fraud.id}`,
          turn: state.turn,
          year: state.year,
          quarter: state.quarter,
          headline: `🚨 Skandal po przesyłce do ${fraud.buyerName}!`,
          body: `${fraud.buyerName} narobił rabanu na całe miasto po otwarciu paczki z głową konia. Pieniędzy nie oddajesz, ale sprawa odbiła się głośnym echem w branży i prasie.\n\n(-8 opinia w branży, -8 opinia publiczna, -5 Skarbówka, +2 mafia)`,
          category: 'economy',
          read: false,
          resolved: true,
          fraudCaseId: fraud.id,
        });
      }
      if (state.news.length > MAX_NEWS) state.news.pop();
      continue;
    }

    // W obu przypadkach (nic nie wysłano / pocięte gazety): ciche 15% szans, że kontrahent oleje
    if (rng.next() < SILENT_IGNORE_CHANCE) {
      fraud.status = 'ignored';
      continue;
    }

    fraud.status = 'awaiting_excuse';
    if (fraud.method === 'nothing') {
      state.news.unshift({
        id: `fraud_nothing_${state.turn}_${i}_${fraud.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `❓ ${fraud.buyerName}: Gdzie jest nasza paczka?! (${fraud.productName})`,
        body: `Kontrahent ${fraud.buyerName} dopomina się o opłacone ${fraud.amount} szt. „${fraud.productName}” (wpłacono ${formatMoney(fraud.lootAmount, state)}).\n\n„Pieniądze poszły w zeszłym kwartale, a towaru jak nie było, tak nie ma. O co tu chodzi?!”`,
        category: 'economy',
        read: false,
        resolved: false,
        fraudCaseId: fraud.id,
      });
    } else {
      state.news.unshift({
        id: `fraud_papers_${state.turn}_${i}_${fraud.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `❓ ${fraud.buyerName}: W paczce są pocięte gazety! (${fraud.productName})`,
        body: `Kontrahent ${fraud.buyerName} otworzył przesyłkę z zamówionymi ${fraud.amount} szt. „${fraud.productName}” (wpłacono ${formatMoney(fraud.lootAmount, state)}).\n\n„Otworzyliśmy karton, a w środku same pocięte gazety zamiast towaru! Jak zamierzacie się z tego wytłumaczyć?!”`,
        category: 'economy',
        read: false,
        resolved: false,
        fraudCaseId: fraud.id,
      });
    }
    if (state.news.length > MAX_NEWS) state.news.pop();
  }
}

export function respondToFraudExcuse(
  state: GameState,
  fraudId: string,
  excuseId: SellFraudExcuseId
): GameState {
  const idx = (state.pendingSellFrauds ?? []).findIndex(f => f.id === fraudId);
  if (idx < 0) return state;

  const orig = state.pendingSellFrauds![idx];
  if (orig.status !== 'awaiting_excuse') return state;

  const cfg = EXCUSE_CONFIG[excuseId];
  if (!cfg) return state;

  const s = structuredClone(state);
  s.undoStack = [];
  const fraud = s.pendingSellFrauds![idx];
  const newsItem = s.news.find(n => n.fraudCaseId === fraudId && !n.resolved);

  const methodOptions =
    fraud.method === 'newspapers' ? FRAUD_EXCUSE_OPTIONS.newspapers : FRAUD_EXCUSE_OPTIONS.nothing;
  const excuseLabel = methodOptions.find(o => o.id === excuseId)?.label ?? excuseId;

  fraud.chosenExcuse = excuseId;

  const rng = makeRng(`${s.seed}:fraud-excuse:${fraud.id}:${excuseId}`, s.turn * 71 + idx * 11);
  const roll = rng.next();

  if (roll < cfg.successChance) {
    const reply = rng.pick(cfg.successReplies);
    fraud.status = 'resolved_success';
    fraud.replyText = reply;

    let bonusNote = 'Upiekło Ci się — pieniądze zostają w kasie, bez spadku reputacji.';
    if (cfg.successRepBonus) {
      s.company.reputation.opiniaBranza = clamp(
        s.company.reputation.opiniaBranza + cfg.successRepBonus.branza
      );
      s.company.reputation.opiniaPubliczna = clamp(
        s.company.reputation.opiniaPubliczna + cfg.successRepBonus.publiczna
      );
      s.company.reputation = recomputeReputation(s);
      bonusNote = `Upiekło Ci się i zyskałeś w oczach rynku (+${cfg.successRepBonus.branza} opinia w branży, +${cfg.successRepBonus.publiczna} opinia publiczna).`;
    }

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nTwoja odpowiedź: ${excuseLabel}\n\nOdpowiedź ${fraud.buyerName}:\n„${reply}”\n\n✓ ${bonusNote}`;
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = `Wymówka udana (${excuseLabel})`;
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '😎',
      category: 'Oszustwo',
      text: `${fraud.buyerName} uwierzył w wymówkę („${reply}”).`,
      target: 'news',
      canUndo: false,
    });
  } else if (roll < cfg.successChance + cfg.neutralChance) {
    const reply = rng.pick(cfg.neutralReplies);
    fraud.status = 'awaiting_followup';
    fraud.replyText = reply;

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nTwoja odpowiedź: ${excuseLabel}\n\nOdpowiedź ${fraud.buyerName}:\n„${reply}”\n\nMożesz teraz dosłać zaległy towar z magazynu albo olać sprawę.`;
      newsItem.resolved = false;
    }

    recordTurnAction(s, {
      icon: '💬',
      category: 'Oszustwo',
      text: `${fraud.buyerName} odpowiada neutralnie („${reply}”) — zdecyduj w Skrzynce, czy dosłać towar.`,
      target: 'news',
      canUndo: false,
    });
  } else {
    const failPool = [...cfg.failReplies];
    if (excuseId === 'valuable_newspapers') {
      if (s.ceo.party === 'PZPR') {
        failPool.push('Tak się kończą interesy z komuchami');
      } else {
        failPool.push('Tak się kończą interesy ze cwaniakami z Solidarności');
      }
    }

    const reply = rng.pick(failPool);
    fraud.status = 'resolved_fail';
    fraud.replyText = reply;

    s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - cfg.repDropBranza);
    s.company.reputation.opiniaPubliczna = clamp(
      s.company.reputation.opiniaPubliczna - cfg.repDropPublic
    );
    adjustCompetitorOpinion(s, fraud.buyerId, -cfg.compOpinionDrop);
    s.company.reputation = recomputeReputation(s);

    const compNote = fraud.buyerIsCompetitor ? `, -${cfg.compOpinionDrop} opinia u tej firmy` : '';

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nTwoja odpowiedź: ${excuseLabel}\n\nOdpowiedź ${fraud.buyerName}:\n„${reply}”\n\n✕ Kompromitacja (-${cfg.repDropBranza} opinia w branży, -${cfg.repDropPublic} opinia publiczna${compNote}).`;
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = `Wymówka nieudana (${excuseLabel})`;
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '🚨',
      category: 'Oszustwo',
      text: `${fraud.buyerName} nie uwierzył w wymówkę — spadek reputacji w branży (-${cfg.repDropBranza}).`,
      target: 'news',
      canUndo: false,
    });
  }

  return s;
}

export function respondToFraudFollowup(
  state: GameState,
  fraudId: string,
  action: 'send_goods' | 'ignore'
): GameState {
  const idx = (state.pendingSellFrauds ?? []).findIndex(f => f.id === fraudId);
  if (idx < 0) return state;

  const orig = state.pendingSellFrauds![idx];
  if (orig.status !== 'awaiting_followup') return state;

  if (action === 'send_goods') {
    const stock = state.company.resources[orig.resId] || 0;
    if (stock < orig.amount) return state;
  }

  const s = structuredClone(state);
  s.undoStack = [];
  const fraud = s.pendingSellFrauds![idx];
  const newsItem = s.news.find(n => n.fraudCaseId === fraudId && !n.resolved);
  const rng = makeRng(`${s.seed}:fraud-followup:${fraud.id}:${action}`, s.turn * 89 + idx * 7);

  if (action === 'send_goods') {
    s.company.resources[fraud.resId] -= fraud.amount;
    if (s.company.resources[fraud.resId] <= 0) {
      delete s.company.resources[fraud.resId];
    }

    fraud.status = 'resolved_neutral_sent';
    const slightFriction = rng.next() < 0.5;
    let outcomeText = 'Towar dotarł na miejsce — sprawa zamknięta bez uszczerbku na reputacji.';

    if (slightFriction) {
      s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - 1);
      adjustCompetitorOpinion(s, fraud.buyerId, -3);
      s.company.reputation = recomputeReputation(s);
      const compNote = fraud.buyerIsCompetitor ? ' oraz -3 opinii u tej firmy' : '';
      outcomeText = `Towar dotarł, ale lekki niesmak pozostał (-1 opinia w branży${compNote}).`;
    }

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nDecyzja: Dosłano ${fraud.amount} szt. „${fraud.productName}”.\n✓ ${outcomeText}`;
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = 'Dosłano zaległy towar';
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '📦',
      category: 'Oszustwo',
      text: `Dosłano zaległy towar (${fraud.amount} szt. „${fraud.productName}”) do ${fraud.buyerName}.`,
      target: 'news',
      canUndo: false,
    });
  } else {
    fraud.status = 'resolved_neutral_ignored';
    const caught = rng.next() < 0.75;

    if (caught) {
      s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - 10);
      s.company.reputation.opiniaPubliczna = clamp(s.company.reputation.opiniaPubliczna - 4);
      adjustCompetitorOpinion(s, fraud.buyerId, -16);
      s.company.reputation = recomputeReputation(s);

      const compNote = fraud.buyerIsCompetitor ? ', -16 opinia u tej firmy' : '';
      if (newsItem) {
        newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nDecyzja: Olano sprawę.\n✕ ${fraud.buyerName} rozpowiedział o wszystkim na rynku (-10 opinia w branży, -4 opinia publiczna${compNote}).`;
        newsItem.resolved = true;
        newsItem.resolvedChoiceId = 'Olano sprawę (strata reputacji)';
        newsItem.read = true;
      }

      recordTurnAction(s, {
        icon: '🚨',
        category: 'Oszustwo',
        text: `Olano prośbę ${fraud.buyerName} — znaczny spadek reputacji w branży (-10).`,
        target: 'news',
        canUndo: false,
      });
    } else {
      if (newsItem) {
        newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nDecyzja: Olano sprawę.\n✓ Tym razem ${fraud.buyerName} machnął ręką i sprawa rozeszła się po kościach.`;
        newsItem.resolved = true;
        newsItem.resolvedChoiceId = 'Olano sprawę (bez konsekwencji)';
        newsItem.read = true;
      }

      recordTurnAction(s, {
        icon: '😎',
        category: 'Oszustwo',
        text: `Olano sprawę z ${fraud.buyerName} — tym razem obyło się bez konsekwencji.`,
        target: 'news',
        canUndo: false,
      });
    }
  }

  return s;
}

// ============================================================================
// OSZUSTWA PO STRONIE ZAKUPÓW (KUPUJ)
// ============================================================================

export function startBuyFraud(
  state: GameState,
  supplier: TradeSupplier,
  offer: TradeProductOffer,
  amount: number,
  method: BuyFraudMethod
): GameState {
  if (amount <= 0) return state;
  if (amount > getRemainingTradeBuyLimit(state)) return state;
  if (method === 'horse_head' && !state.ceo.inMafia) return state;

  const remainingOfferStock = getRemainingOfferStock(state, offer);
  if (remainingOfferStock !== null && amount > remainingOfferStock) return state;

  const currentStock = Object.values(state.company.resources).reduce((a, b) => a + b, 0);
  const capacity =
    state.company.warehouseCapacity || COMPANY_SIZE_CONFIG[state.company.size].warehouseCapacity;
  if (currentStock + amount > capacity) return state;

  const fraudKey = `buy__${offer.offerKey}`;
  if (state.fraudAttemptedThisTurn?.[fraudKey]) return state;

  const s = structuredClone(state);
  s.undoStack = [];
  if (!s.fraudAttemptedThisTurn) s.fraudAttemptedThisTurn = {};
  if (!Array.isArray(s.pendingBuyFrauds)) s.pendingBuyFrauds = [];

  // Obliczamy należną kwotę (jak przy uczciwym zakupie) — na wypadek spłaty w wariancie neutralnym
  const bulkDiscount = amount >= 50 ? 0.25 : amount >= 10 ? 0.10 : 0;
  const allianceDiscount = getAllianceTradeDiscount(s);
  const totalDiscount = Math.min(0.45, bulkDiscount + allianceDiscount);
  const owedAmount = Math.max(10, Math.round(offer.buyPrice * amount * (1 - totalDiscount)));

  // Towar trafia od razu do magazynu bez wydawania gotówki
  let finalQuality = Math.max(1, Math.min(10, offer.quality || 1));
  if (offer.isMysteryBag) {
    const qMin = offer.qualityRange?.[0] ?? 1;
    const qMax = offer.qualityRange?.[1] ?? 10;
    const bagRng = makeRng(
      `${s.seed}:mystery-bag-buyfraud:${offer.offerKey}`,
      s.turn * 107 + (s.tradeBoughtThisTurn ?? 0) * 7 + amount
    );
    finalQuality = bagRng.int(qMin, qMax);
  }

  const resId = `item__${offer.productId}__q${finalQuality}`;
  s.company.resources[resId] = (s.company.resources[resId] || 0) + amount;
  s.tradeBoughtThisTurn = (s.tradeBoughtThisTurn ?? 0) + amount;
  s.fraudAttemptedThisTurn[fraudKey] = 'pending';

  if (offer.availableStock !== null) {
    if (!s.tradeOfferPurchasedThisTurn) s.tradeOfferPurchasedThisTurn = {};
    s.tradeOfferPurchasedThisTurn[offer.offerKey] =
      (s.tradeOfferPurchasedThisTurn[offer.offerKey] ?? 0) + amount;
  }

  const fraudCase: PendingBuyFraud = {
    id: `buyfraud_${s.turn}_${s.pendingBuyFrauds.length}_${supplier.id}`,
    createdTurn: s.turn,
    method,
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierIsCompetitor: supplier.id.startsWith('comp_'),
    offerKey: offer.offerKey,
    productId: offer.productId,
    productName: offer.name,
    amount,
    owedAmount,
    status: 'pending',
  };

  s.pendingBuyFrauds.push(fraudCase);

  const methodLabel =
    method === 'fake_transfer'
      ? 'nie wysłano zapłaty (lewy kwit)'
      : method === 'newspapers'
        ? 'wręczono kopertę z pociętymi gazetami'
        : 'wysłano głowę konia (mafia)';

  const mysteryNote = offer.isMysteryBag ? ` (wylosowana jakość: ${finalQuality}/10)` : '';

  recordTurnAction(s, {
    icon: method === 'horse_head' ? '🐴' : '🎭',
    category: 'Oszustwo',
    text: `Przejęto ${amount} szt. „${offer.name}” od ${supplier.name}${mysteryNote} (${methodLabel}).`,
    target: 'buy',
    canUndo: false,
  });

  return s;
}

export function resolvePendingBuyFrauds(state: GameState): void {
  const list = state.pendingBuyFrauds ?? [];
  if (list.length === 0) return;

  for (let i = 0; i < list.length; i++) {
    const fraud = list[i];
    if (fraud.status !== 'pending') continue;

    const rng = makeRng(`${state.seed}:buy-fraud-resolve:${fraud.id}`, state.turn * 67 + i * 23);

    if (fraud.method === 'horse_head') {
      const intimidated = rng.next() < 0.80;
      if (intimidated) {
        fraud.status = 'resolved_success';
        state.company.reputation.opiniaMafia = clamp(state.company.reputation.opiniaMafia + 3);
        state.company.reputation.opiniaPubliczna = clamp(state.company.reputation.opiniaPubliczna - 2);
        adjustCompetitorOpinion(state, fraud.supplierId, -10);
        state.company.reputation = recomputeReputation(state);

        state.news.unshift({
          id: `buyfraud_horse_ok_${state.turn}_${i}_${fraud.id}`,
          turn: state.turn,
          year: state.year,
          quarter: state.quarter,
          headline: `🐴 ${fraud.supplierName} umarza fakturę bez słowa`,
          body: `Po otrzymaniu Twojej „przesyłki specjalnej” zamiast zapłaty za ${fraud.amount} szt. „${fraud.productName}”, ${fraud.supplierName} odesłał krótką notkę: „Faktura opłacona w całości. Dziękujemy za współpracę. Miłego dnia.”\n\n(+3 opinia wśród mafii, -2 opinia publiczna)`,
          category: 'economy',
          read: false,
          resolved: true,
          buyFraudCaseId: fraud.id,
        });
      } else {
        fraud.status = 'resolved_fail';
        state.company.reputation.opiniaMafia = clamp(state.company.reputation.opiniaMafia + 2);
        state.company.reputation.opiniaBranza = clamp(state.company.reputation.opiniaBranza - 8);
        state.company.reputation.opiniaPubliczna = clamp(state.company.reputation.opiniaPubliczna - 8);
        state.company.reputation.opiniaSkarbowa = clamp(state.company.reputation.opiniaSkarbowa - 5);
        adjustCompetitorOpinion(state, fraud.supplierId, -30);
        state.company.reputation = recomputeReputation(state);

        state.news.unshift({
          id: `buyfraud_horse_leak_${state.turn}_${i}_${fraud.id}`,
          turn: state.turn,
          year: state.year,
          quarter: state.quarter,
          headline: `🚨 Skandal po przesyłce do dostawcy ${fraud.supplierName}!`,
          body: `${fraud.supplierName} narobił rabanu na całe miasto po otrzymaniu głowy konia zamiast zapłaty za towar. Towar zostaje u Ciebie, ale sprawa odbiła się głośnym echem w branży.\n\n(-8 opinia w branży, -8 opinia publiczna, -5 Skarbówka, +2 mafia)`,
          category: 'economy',
          read: false,
          resolved: true,
          buyFraudCaseId: fraud.id,
        });
      }
      if (state.news.length > MAX_NEWS) state.news.pop();
      continue;
    }

    // Ciche 15% szans w obu przypadkach, że dostawca nie ogarnie i oleje
    if (rng.next() < SILENT_IGNORE_CHANCE) {
      fraud.status = 'ignored';
      continue;
    }

    fraud.status = 'awaiting_excuse';
    if (fraud.method === 'fake_transfer') {
      state.news.unshift({
        id: `buyfraud_transfer_${state.turn}_${i}_${fraud.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `❓ ${fraud.supplierName}: Gdzie są pieniądze za towar?! (${fraud.productName})`,
        body: `Dostawca ${fraud.supplierName} upomina się o zapłatę ${formatMoney(fraud.owedAmount, state)} za odebrane ${fraud.amount} szt. „${fraud.productName}”.\n\n„Towar wyjechał z naszego magazynu w zeszłym kwartale, a pieniędzy jak nie było, tak nie ma. O co tu chodzi?!”`,
        category: 'economy',
        read: false,
        resolved: false,
        buyFraudCaseId: fraud.id,
      });
    } else {
      state.news.unshift({
        id: `buyfraud_papers_${state.turn}_${i}_${fraud.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `❓ ${fraud.supplierName}: W kopercie są pocięte gazety! (${fraud.productName})`,
        body: `Dostawca ${fraud.supplierName} otworzył kopertę z zapłatą ${formatMoney(fraud.owedAmount, state)} za ${fraud.amount} szt. „${fraud.productName}”.\n\n„Otworzyliśmy kopertę, a w środku same pocięte gazety zamiast banknotów! Jak zamierzacie się z tego wytłumaczyć?!”`,
        category: 'economy',
        read: false,
        resolved: false,
        buyFraudCaseId: fraud.id,
      });
    }
    if (state.news.length > MAX_NEWS) state.news.pop();
  }
}

export function respondToBuyFraudExcuse(
  state: GameState,
  fraudId: string,
  excuseId: BuyFraudExcuseId
): GameState {
  const idx = (state.pendingBuyFrauds ?? []).findIndex(f => f.id === fraudId);
  if (idx < 0) return state;

  const orig = state.pendingBuyFrauds![idx];
  if (orig.status !== 'awaiting_excuse') return state;

  const cfg = BUY_EXCUSE_CONFIG[excuseId];
  if (!cfg) return state;

  const s = structuredClone(state);
  s.undoStack = [];
  const fraud = s.pendingBuyFrauds![idx];
  const newsItem = s.news.find(n => n.buyFraudCaseId === fraudId && !n.resolved);

  const methodOptions =
    fraud.method === 'newspapers'
      ? BUY_FRAUD_EXCUSE_OPTIONS.newspapers
      : BUY_FRAUD_EXCUSE_OPTIONS.fake_transfer;
  const excuseLabel = methodOptions.find(o => o.id === excuseId)?.label ?? excuseId;

  fraud.chosenExcuse = excuseId;

  const rng = makeRng(`${s.seed}:buyfraud-excuse:${fraud.id}:${excuseId}`, s.turn * 79 + idx * 13);
  const roll = rng.next();

  if (roll < cfg.successChance) {
    const reply = rng.pick(cfg.successReplies);
    fraud.status = 'resolved_success';
    fraud.replyText = reply;

    let bonusNote = 'Upiekło Ci się — towar zostaje w magazynie za darmo, bez spadku reputacji.';
    if (cfg.successRepBonus) {
      s.company.reputation.opiniaBranza = clamp(
        s.company.reputation.opiniaBranza + cfg.successRepBonus.branza
      );
      s.company.reputation.opiniaPubliczna = clamp(
        s.company.reputation.opiniaPubliczna + cfg.successRepBonus.publiczna
      );
      s.company.reputation = recomputeReputation(s);
      bonusNote = `Upiekło Ci się i zyskałeś w oczach rynku (+${cfg.successRepBonus.branza} opinia w branży, +${cfg.successRepBonus.publiczna} opinia publiczna).`;
    }

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nTwoja odpowiedź: ${excuseLabel}\n\nOdpowiedź ${fraud.supplierName}:\n„${reply}”\n\n✓ ${bonusNote}`;
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = `Wymówka udana (${excuseLabel})`;
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '😎',
      category: 'Oszustwo',
      text: `${fraud.supplierName} uwierzył w wymówkę („${reply}”).`,
      target: 'news',
      canUndo: false,
    });
  } else if (roll < cfg.successChance + cfg.neutralChance) {
    const reply = rng.pick(cfg.neutralReplies);
    fraud.status = 'awaiting_followup';
    fraud.replyText = reply;

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nTwoja odpowiedź: ${excuseLabel}\n\nOdpowiedź ${fraud.supplierName}:\n„${reply}”\n\nMożesz teraz uregulować zaległą kwotę (${formatMoney(fraud.owedAmount, s)}) albo olać sprawę.`;
      newsItem.resolved = false;
    }

    recordTurnAction(s, {
      icon: '💬',
      category: 'Oszustwo',
      text: `${fraud.supplierName} odpowiada neutralnie („${reply}”) — zdecyduj w Skrzynce, czy zapłacić.`,
      target: 'news',
      canUndo: false,
    });
  } else {
    const failPool = [...cfg.failReplies];
    if (excuseId === 'valuable_newspapers_buy') {
      if (s.ceo.party === 'PZPR') {
        failPool.push('Tak się kończą interesy z komuchami');
      } else {
        failPool.push('Tak się kończą interesy ze cwaniakami z Solidarności');
      }
    }

    const reply = rng.pick(failPool);
    fraud.status = 'resolved_fail';
    fraud.replyText = reply;

    s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - cfg.repDropBranza);
    s.company.reputation.opiniaPubliczna = clamp(
      s.company.reputation.opiniaPubliczna - cfg.repDropPublic
    );
    adjustCompetitorOpinion(s, fraud.supplierId, -cfg.compOpinionDrop);
    s.company.reputation = recomputeReputation(s);

    const compNote = fraud.supplierIsCompetitor ? `, -${cfg.compOpinionDrop} opinia u tej firmy` : '';

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nTwoja odpowiedź: ${excuseLabel}\n\nOdpowiedź ${fraud.supplierName}:\n„${reply}”\n\n✕ Kompromitacja (-${cfg.repDropBranza} opinia w branży, -${cfg.repDropPublic} opinia publiczna${compNote}).`;
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = `Wymówka nieudana (${excuseLabel})`;
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '🚨',
      category: 'Oszustwo',
      text: `${fraud.supplierName} nie uwierzył w wymówkę — spadek reputacji w branży (-${cfg.repDropBranza}).`,
      target: 'news',
      canUndo: false,
    });
  }

  return s;
}

export function respondToBuyFraudFollowup(
  state: GameState,
  fraudId: string,
  action: 'pay_money' | 'ignore'
): GameState {
  const idx = (state.pendingBuyFrauds ?? []).findIndex(f => f.id === fraudId);
  if (idx < 0) return state;

  const orig = state.pendingBuyFrauds![idx];
  if (orig.status !== 'awaiting_followup') return state;

  if (action === 'pay_money' && state.company.finances.stanKonta < orig.owedAmount) {
    return state;
  }

  const s = structuredClone(state);
  s.undoStack = [];
  const fraud = s.pendingBuyFrauds![idx];
  const newsItem = s.news.find(n => n.buyFraudCaseId === fraudId && !n.resolved);
  const rng = makeRng(`${s.seed}:buyfraud-followup:${fraud.id}:${action}`, s.turn * 93 + idx * 11);

  if (action === 'pay_money') {
    s.company.finances.stanKonta -= fraud.owedAmount;
    s.company.finances.wydatki.zakupy += fraud.owedAmount;

    fraud.status = 'resolved_neutral_paid';
    const slightFriction = rng.next() < 0.5;
    let outcomeText = 'Pieniądze dotarły na czas — sprawa zamknięta bez uszczerbku na reputacji.';

    if (slightFriction) {
      s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - 1);
      adjustCompetitorOpinion(s, fraud.supplierId, -3);
      s.company.reputation = recomputeReputation(s);
      const compNote = fraud.supplierIsCompetitor ? ' oraz -3 opinii u tej firmy' : '';
      outcomeText = `Pieniądze dotarły, ale lekki niesmak pozostał (-1 opinia w branży${compNote}).`;
    }

    if (newsItem) {
      newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nDecyzja: Zapłacono zaległe ${formatMoney(fraud.owedAmount, s)}.\n✓ ${outcomeText}`;
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = 'Zapłacono zaległą fakturę';
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '💸',
      category: 'Oszustwo',
      text: `Uregulowano zaległą fakturę (${formatMoney(fraud.owedAmount, s)}) u ${fraud.supplierName}.`,
      target: 'news',
      canUndo: false,
    });
  } else {
    fraud.status = 'resolved_neutral_ignored';
    const caught = rng.next() < 0.75;

    if (caught) {
      s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - 10);
      s.company.reputation.opiniaPubliczna = clamp(s.company.reputation.opiniaPubliczna - 4);
      adjustCompetitorOpinion(s, fraud.supplierId, -16);
      s.company.reputation = recomputeReputation(s);

      const compNote = fraud.supplierIsCompetitor ? ', -16 opinia u tej firmy' : '';
      if (newsItem) {
        newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nDecyzja: Olano sprawę.\n✕ ${fraud.supplierName} rozpowiedział o wszystkim na rynku (-10 opinia w branży, -4 opinia publiczna${compNote}).`;
        newsItem.resolved = true;
        newsItem.resolvedChoiceId = 'Olano sprawę (strata reputacji)';
        newsItem.read = true;
      }

      recordTurnAction(s, {
        icon: '🚨',
        category: 'Oszustwo',
        text: `Olano wezwanie ${fraud.supplierName} — znaczny spadek reputacji w branży (-10).`,
        target: 'news',
        canUndo: false,
      });
    } else {
      if (newsItem) {
        newsItem.body = `${newsItem.body ?? ''}\n\n────────────────\nDecyzja: Olano sprawę.\n✓ Tym razem ${fraud.supplierName} machnął ręką i sprawa rozeszła się po kościach.`;
        newsItem.resolved = true;
        newsItem.resolvedChoiceId = 'Olano sprawę (bez konsekwencji)';
        newsItem.read = true;
      }

      recordTurnAction(s, {
        icon: '😎',
        category: 'Oszustwo',
        text: `Olano sprawę z ${fraud.supplierName} — tym razem obyło się bez konsekwencji.`,
        target: 'news',
        canUndo: false,
      });
    }
  }

  return s;
}