import type { Castle, CastleEvent, CastleFaction, CastlesCardState, CastlesState } from '../../../../ipc/types';
import { inDanger, sameAccount } from './castles-data';

// Real snapshot of 17/12/2026: [block_x, block_y, faction, strength %, commanders, adjacent official indices], by array position.
const SNAPSHOT: [number, number, number, number, number, number[]][] = [[-2,12,0,75,25,[34,43,68,77]],[-8,14,1,50,4,[91,50]],[7,10,1,95,0,[9,85,26,67,22]],[-14,3,2,73,2,[23,90,28,58,45]],[8,4,2,0,82,[7,93,31,10,42]],[11,13,1,81,0,[82,76,85,67,96,38]],[-12,10,0,43,4,[73,89,12,40]],[7,4,0,98,6,[4,10,93,8]],[6,1,0,100,443,[18,7]],[6,8,0,100,28,[10,2,26]],[6,6,0,47,91,[9,7,4,75]],[-12,14,2,17,3,[89,12,91]],[-13,12,0,44,1,[89,11,6]],[12,9,1,12,2,[22,24,38,67,52,27]],[20,2,0,100,1,[80]],[14,0,1,100,3,[72]],[-10,18,1,87,1,[50,32,81]],[-16,14,0,100,1,[61]],[4,2,0,100,5791,[8]],[-17,1,0,76,6,[45,51]],[-22,2,0,87,1,[54,51,78,39]],[-5,10,0,71,22,[56,34,60]],[10,9,0,97,0,[13,67,27,85,2]],[-11,3,2,53,9,[90,95,63,3,66]],[13,7,1,37,0,[52,13,53,27,42,46]],[-5,20,1,86,1,[33,81,71,49,86]],[4,10,0,100,27,[2,9,55]],[11,6,2,0,13,[42,53,24,22,13,52]],[-16,5,2,44,3,[70,58,45,3,97]],[17,11,1,29,2,[99,84,41]],[-6,4,2,100,125,[62,59,63,57,95,79]],[10,2,0,53,16,[93,4,42]],[-11,19,1,88,1,[16,50]],[-5,18,1,100,2,[25,81,71,49]],[-4,12,2,0,14,[0,21]],[7,15,0,100,2,[83,87,74,65,88]],[12,17,1,69,3,[88,76]],[0,17,1,73,5,[77,44,49]],[13,11,1,56,1,[96,82,13,5,67]],[-21,4,0,87,3,[94,78,20,51]],[-15,9,1,65,1,[47,58,6]],[17,8,2,0,1,[99,46,29,52]],[11,5,1,50,1,[53,27,24,93,31,4,52]],[-1,10,0,100,45,[68,0,55,48]],[0,19,1,44,3,[49,37,86,71,69]],[-17,3,2,0,0,[19,70,28,78,3,51]],[16,6,1,65,0,[41,52,24]],[-16,10,0,93,1,[40,61]],[1,8,0,100,130,[55,68,75,43]],[-2,19,1,86,1,[71,44,86,37,33,25]],[-9,17,0,0,2,[16,81,32,91,1]],[-20,1,0,52,2,[54,78,20,19,39,45]],[14,7,2,51,0,[24,46,53,13,27,41,42]],[12,5,1,37,2,[42,27,24,52]],[-22,1,0,87,2,[20,51,78]],[1,10,0,100,36,[48,43,68,26]],[-6,9,0,93,24,[21,57,60]],[-7,7,1,21,60,[56,64,59,30,60]],[-14,6,1,38,5,[28,66,40,70,3]],[-8,5,2,0,16,[63,64,30,95,57,62]],[-8,10,0,91,7,[56,73,21,57]],[-18,12,0,100,0,[47,17]],[-6,3,2,72,181,[30,59,98,95,92,63]],[-9,4,2,0,11,[95,59,64,23,30,62,98]],[-9,6,1,92,0,[59,63,57,66,73,95]],[8,18,0,100,3,[87,88,83,35]],[-12,6,1,66,7,[58,64,23]],[10,11,1,97,0,[85,22,5,13,82,2,38]],[-1,9,0,100,60,[43,48,55,0]],[3,19,0,74,1,[44]],[-17,5,1,5,2,[28,97,45,58,94]],[-3,20,1,86,0,[86,49,25,44,33]],[15,3,1,100,0,[15]],[-10,9,0,100,9,[6,60,64]],[5,15,0,100,4,[35,87,83]],[3,6,0,100,370,[48,10]],[11,14,1,63,1,[5,82,88,85,96,83,36]],[-1,15,0,69,3,[37,0]],[-20,3,1,0,3,[39,94,51,20,54,45]],[21,4,0,100,1,[14]],[-7,19,1,86,2,[25,33,16,50]],[12,13,1,63,1,[5,76,96,38,67,85]],[8,15,0,91,3,[35,87,88,65,74,76,85]],[17,13,0,91,1,[29,96]],[9,12,0,24,7,[67,5,76,2,82,22,83]],[-2,21,0,0,3,[71,49,44,25]],[7,17,0,100,2,[65,35,83,88,74]],[10,16,0,71,1,[83,36,76,65,87,35]],[-12,12,0,99,0,[12,11,6]],[-12,1,1,96,1,[23,3]],[-9,14,0,22,4,[1,11,50]],[-5,0,1,100,1321,[62,98]],[9,3,1,56,26,[31,4,7,42]],[-20,5,0,61,1,[39,78,97,70]],[-9,3,2,0,7,[63,59,98,23,62,30,64]],[14,13,1,100,184,[82,38,5,84,76]],[-18,7,0,100,240,[70,28,94]],[-8,1,2,31,42,[95,62,92,63]],[18,9,2,100,101,[41,29]]];

const FACTIONS: CastleFaction[] = ['Ezomyte', 'Maraketh', 'Karui'];
const OWNERS = ['Lobo#4004', 'Areia#2002', 'Tala#3003', 'Brasa#5005', 'Rio#6006', 'Duna#7007', 'Mar#8008'];
const ME = 'Exilado#1001';
const MINE = [10, 48];
const SIEGE = [7, 48];
const BLOOD_MOON = [56, 13];
const HOUR = 60 * 60 * 1000;
// Sample friends for the browser preview (the real list lives in config.castles.follow).
export const DEMO_FOLLOW: readonly string[] = ['Lobo#4004', 'Tala#3003'];

// The API skips index 79, so positions from 79 on are one index ahead.
const official = (pos: number): number => (pos >= 79 ? pos + 1 : pos);

// Sample data for the browser preview (#/castelos?demo=1 and #/castles-card?demo=1): accounts, "yours", the siege and the blood moon are examples.
export function demoCastlesState(): CastlesState {
  const now = Date.now();
  const castles: Castle[] = SNAPSHOT.map(([x, y, f, strength, commanders, adjacent], pos) => {
    const index = official(pos);
    return {
      index,
      x,
      y,
      // Spread over three days so the 24 h line and "taken today" have something to show.
      captured: new Date(now - (0.3 + ((pos * 7) % 31) * 2.2) * HOUR).toISOString(),
      faction: FACTIONS[f],
      account: MINE.includes(index) ? ME : OWNERS[pos % OWNERS.length],
      strength: strength / 100,
      commanders,
      adjacent,
      flags: [...(SIEGE.includes(index) ? ['under_attack'] : []), ...(BLOOD_MOON.includes(index) ? ['blood_moon'] : [])],
      underAttack: SIEGE.includes(index),
      bloodMoon: BLOOD_MOON.includes(index),
    };
  });
  const ev = (minutes: number, kind: CastleEvent['kind'], index: number, faction: CastleFaction, previousFaction?: CastleFaction): CastleEvent => ({
    at: now - minutes * 60 * 1000,
    kind,
    index,
    faction,
    previousFaction,
    account: castles.find((c) => c.index === index)?.account ?? '',
    mine: MINE.includes(index) || kind === 'lost',
  });
  return {
    status: 'ok',
    league: 'Conquerors of Wraeclast',
    leagues: ['Conquerors of Wraeclast', 'SSF Conquerors of Wraeclast', 'Hardcore Conquerors of Wraeclast', 'HC SSF Conquerors of Wraeclast'],
    updatedAt: new Date(now - 3 * 60 * 1000).toISOString(),
    fetchedAt: now - 3 * 60 * 1000,
    nextAt: now + 2 * 60 * 1000,
    castles,
    events: [
      ev(4, 'attacked', 48, 'Ezomyte'),
      ev(12, 'captured', 13, 'Maraketh', 'Karui'),
      ev(40, 'captured', 7, 'Ezomyte', 'Maraketh'),
      ev(65, 'captured', 2, 'Maraketh', 'Ezomyte'),
      ev(130, 'captured', 9, 'Ezomyte', 'Karui'),
      ev(190, 'captured', 24, 'Maraketh', 'Karui'),
      ev(260, 'lost', 75, 'Karui', 'Ezomyte'),
      ev(330, 'attacked', 31, 'Ezomyte'),
    ],
    dayStart: { Ezomyte: 43, Maraketh: 37, Karui: 19 },
    account: ME,
  };
}

export function demoCastlesCard(): CastlesCardState {
  const s = demoCastlesState();
  const counts = { Ezomyte: 0, Maraketh: 0, Karui: 0 } as Record<CastleFaction, number>;
  for (const c of s.castles) counts[c.faction]++;
  const mine = s.castles.filter((c) => sameAccount(c.account, s.account)).map((c) => ({ index: c.index, faction: c.faction, underAttack: inDanger(c) }));
  return { status: 'ok', counts, account: s.account, mine };
}
