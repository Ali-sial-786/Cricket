// The eight (invented) sides. Pure JS: read by the game, the score graphics, the kits and the crowd.
//
//   c1 c2 ink   the score bug and the big screen (theme.js teamByName)
//   kit         the shirts (render/playerLook.js: kit1 shirt, kit2 trim and lettering, kit3 headgear, kit4 trousers, panel yoke)
//   fans        what their supporters wear (render/crowd.js): a this season's shirt, b its trim, alt older and change shirts, tee plain tops
//   sponsor     the chest: an invented name and the swash under it
//   players     the eleven in batting order; `bowlers`: who bowls what, in the order they come on ([place in the eleven, type of aiBowler.js]);
//               one of each side's five is a left-armer
//   bat, bowl   how good they are, 1 to 5 (what the Teams page shows and what cup.js plays the other games with), and
//               what it does when the computer plays them: sigma scales its batters' errors (squad.js), aggr how much
//               they go for it, acc and pace the bowlers' accuracy and speed. Summit Stars are the standard side: every
//               number 0 or 1, so what the difficulty levels were measured with is what they still are.
export const TEAMS = {
  HK: { id: 'HK', name: 'Harbour Kings', short: 'HK', c1: '#1f5fd1', c2: '#3d8bff', ink: '#ffffff', style: 'A bit of everything',
    kit: { kit1: 0x1d4fb0, kit2: 0xf3c331, kit3: 0x10275e, kit4: 0x14306e, panel: 0x16408f }, sponsor: { text: 'VANTARO', accent: '#f3c331' },
    fans: { a: [0x1f4fa8, 0x1d4a9e, 0x2a5cb8, 0x14285a], b: [0xf2c12e, 0xe8b322, 0xffffff], alt: [0x18244a, 0x5b8fd6, 0xf2c12e, 0xf4f4f4], tee: [0x2a4a8a, 0x1c2a50, 0x3d68b0, 0xe8b322] },
    players: ['J. Carter', 'K. Mensah', 'R. Tanaka', 'D. Okafor', 'S. Whitlock', 'A. Rahimi', 'T. Vance', 'P. Sorley', 'G. Achterberg', 'I. Quaye', 'B. Harrowgate'], keeper: 4,
    bowlers: [[8, 'swing'], [9, 'fast'], [7, 'offspin'], [6, 'seam'], [10, 'leftspin']],
    bat: 4, bowl: 3, sigma: 0.97, aggr: 0.02, acc: 0.01, pace: 0 },
  SS: { id: 'SS', name: 'Summit Stars', short: 'SS', c1: '#b3122f', c2: '#ff4d5e', ink: '#ffffff', style: 'Well drilled, no weak spot',
    kit: { kit1: 0xb5231d, kit2: 0xf6f3ea, kit3: 0x5a100d, kit4: 0x761611, panel: 0x8e1813 }, sponsor: { text: 'ODELLA', accent: '#1a1a1a' },
    fans: { a: [0xb3221c, 0xa51e19, 0xc42b23, 0x7a1712], b: [0xf4f4f4, 0xffffff, 0x1a1a1a], alt: [0x6e1410, 0xf4f4f4, 0x1a1a1a, 0x8a2a2a], tee: [0x9a2620, 0x5d1a17, 0xf4f4f4, 0x1a1a1a] },
    players: ['M. Delgado', 'P. Nwosu', 'H. Lindqvist', 'C. Bairam', 'O. Fairweather', 'N. Kapule', 'E. Brandt', 'N. Satomi', 'T. Haleford', 'C. Warrick', 'R. Thunder'], keeper: 4,
    bowlers: [[8, 'leftfast'], [10, 'fast'], [7, 'offspin'], [6, 'seam'], [9, 'legspin']],
    bat: 3, bowl: 3, sigma: 1, aggr: 0, acc: 0, pace: 0 },
  DF: { id: 'DF', name: 'Desert Foxes', short: 'DF', c1: '#b5480f', c2: '#ff8a3c', ink: '#ffffff', style: 'Three spinners and a lot of patience',
    kit: { kit1: 0xd4601a, kit2: 0xfff0d2, kit3: 0x4a2210, kit4: 0x5c2c14, panel: 0xa94812 }, sponsor: { text: 'KESTRO', accent: '#4a2210' },
    fans: { a: [0xd4601a, 0xe2702a, 0xc05414, 0x5c2c14], b: [0xfff0d2, 0xffffff, 0x4a2210], alt: [0x4a2210, 0xf0a35a, 0xfff0d2, 0x2b2b2b], tee: [0xe08a4a, 0x7a3a18, 0xfff0d2, 0x4a2210] },
    players: ['Z. Harlan', 'F. Oduya', 'S. Belmonte', 'Q. Rashleigh', 'W. Tirol', 'A. Kovacek', 'V. Dastoor', 'H. Banerly', 'Y. Faroukh', 'L. Adebisi', 'O. Stormont'], keeper: 3,
    bowlers: [[10, 'fast'], [7, 'offspin'], [8, 'legspin'], [6, 'seam'], [9, 'leftspin']],
    bat: 3, bowl: 4, sigma: 0.96, aggr: -0.06, acc: 0.04, pace: -0.01 },
  CS: { id: 'CS', name: 'Coral Bay Sharks', short: 'CS', c1: '#0a7f7a', c2: '#27c9bd', ink: '#ffffff', style: 'Raw pace, and a brittle batting order',
    kit: { kit1: 0x12908a, kit2: 0xffffff, kit3: 0x0b2a3c, kit4: 0x0f3a50, panel: 0x0c6d74 }, sponsor: { text: 'MAREVO', accent: '#0b2a3c' },
    fans: { a: [0x12908a, 0x0f857f, 0x22a8a0, 0x0b2a3c], b: [0xffffff, 0xe6f7f5, 0x0b2a3c], alt: [0x0b2a3c, 0x7fd8d2, 0xffffff, 0xff7f6a], tee: [0x2b7f7b, 0x0f3a50, 0xffffff, 0xff7f6a] },
    players: ['R. Kealoha', 'T. Osei', 'N. Marchetti', 'J. Pellerin', 'D. Solberg', 'C. Ruatapu', 'M. Vanderlyn', 'S. Okoroji', 'K. Brightwell', 'X. Thornbury', 'P. Zielinski'], keeper: 5,
    bowlers: [[10, 'fast'], [9, 'leftfast'], [8, 'swing'], [6, 'seam'], [7, 'legspin']],
    bat: 2, bowl: 5, sigma: 1.08, aggr: 0.08, acc: 0.03, pace: 0.03 },
  GR: { id: 'GR', name: 'Greenvale Rangers', short: 'GR', c1: '#1c6b34', c2: '#46b763', ink: '#ffffff', style: 'Swing, seam and nothing given away',
    kit: { kit1: 0x2f8f45, kit2: 0xffe36b, kit3: 0x123d20, kit4: 0x17502a, panel: 0x1f6f35 }, sponsor: { text: 'FERNWAY', accent: '#ffe36b' },
    fans: { a: [0x2f8f45, 0x27803c, 0x3fa256, 0x123d20], b: [0xffe36b, 0xf5d84a, 0xffffff], alt: [0x123d20, 0x9ed6a6, 0xffe36b, 0xf4f4f4], tee: [0x3c7a48, 0x17502a, 0xffe36b, 0xf4f4f4] },
    players: ['E. Thistlewood', 'B. Amankwah', 'I. Castellan', 'G. Norrby', 'L. Hawtrey', 'M. Sivanath', 'D. Marchbank', 'A. Renner', 'J. Whitbury', 'K. Ndukwe', 'R. Ollerton'], keeper: 4,
    bowlers: [[8, 'swing'], [7, 'swing'], [6, 'seam'], [9, 'seam'], [10, 'leftspin']],
    bat: 3, bowl: 4, sigma: 0.98, aggr: -0.05, acc: 0.06, pace: -0.01 },
  MP: { id: 'MP', name: 'Midnight Panthers', short: 'MP', c1: '#23212f', c2: '#e0409a', ink: '#ffffff', style: 'They swing at everything',
    kit: { kit1: 0x24232e, kit2: 0xf04fa8, kit3: 0x111017, kit4: 0x1a1922, panel: 0x3a2140 }, sponsor: { text: 'NOCTRA', accent: '#f04fa8' },
    fans: { a: [0x24232e, 0x2d2b3a, 0x1a1922, 0x3a2140], b: [0xf04fa8, 0xff7cc4, 0xffffff], alt: [0xf04fa8, 0x4a3a5e, 0xffffff, 0x111017], tee: [0x35333f, 0xb93a80, 0xffffff, 0x1a1922] },
    players: ['V. Moreau', 'L. Tangata', 'O. Blackwood', 'C. Adomako', 'T. Yildiran', 'S. Fontaine', 'J. Kruszek', 'A. Bellamont', 'N. Drakeford', 'H. Ortega', 'W. Sutcombe'], keeper: 1,
    bowlers: [[9, 'fast'], [8, 'leftfast'], [7, 'legspin'], [6, 'seam'], [10, 'offspin']],
    bat: 5, bowl: 2, sigma: 0.98, aggr: 0.15, acc: -0.05, pace: 0.01 },
  PL: { id: 'PL', name: 'Prairie Lions', short: 'PL', c1: '#a87a00', c2: '#ffc72e', ink: '#1b2410', style: 'Champions. The side to beat',
    kit: { kit1: 0xf0bd1e, kit2: 0x14432a, kit3: 0x0f3320, kit4: 0x14432a, panel: 0xd9a512 }, sponsor: { text: 'SOLARIN', accent: '#14432a' },
    fans: { a: [0xf0bd1e, 0xe5b015, 0xf7cc3e, 0x14432a], b: [0x14432a, 0x0f3320, 0xffffff], alt: [0x14432a, 0xffe08a, 0xf4f4f4, 0x2c6b45], tee: [0xe9c24a, 0x1d5636, 0xf4f4f4, 0x14432a] },
    players: ['G. Hollander', 'A. Mwangale', 'S. Eriksund', 'R. Costigan', 'P. Nakasone', 'D. Fairburn', 'M. Tavares', 'I. Lindell', 'C. Wainford', 'E. Stonehouse', 'J. Uzoma'], keeper: 4,
    bowlers: [[9, 'fast'], [8, 'swing'], [7, 'legspin'], [10, 'leftfast'], [6, 'offspin']],
    bat: 5, bowl: 5, sigma: 0.9, aggr: 0.04, acc: 0.07, pace: 0.02 },
  CK: { id: 'CK', name: 'Citadel Knights', short: 'CK', c1: '#4b2a91', c2: '#9a6cf0', ink: '#ffffff', style: 'Hard to score off, slow to score',
    kit: { kit1: 0x5a31a6, kit2: 0xe6e9f2, kit3: 0x2a1656, kit4: 0x361d6b, panel: 0x452384 }, sponsor: { text: 'VELMORA', accent: '#c9ced9' },
    fans: { a: [0x5a31a6, 0x522c99, 0x6b3fbb, 0x2a1656], b: [0xe6e9f2, 0xffffff, 0xc9ced9], alt: [0x2a1656, 0xb79ae6, 0xe6e9f2, 0x8d93a3], tee: [0x6b4aa6, 0x361d6b, 0xe6e9f2, 0x8d93a3] },
    players: ['H. Pemberton', 'J. Achebe', 'L. Vasquero', 'T. Merriweather', 'K. Oyelaran', 'B. Strand', 'R. Caldecott', 'F. Montague', 'S. Ivarsen', 'D. Bankole', 'N. Ashdown'], keeper: 3,
    bowlers: [[8, 'swing'], [9, 'fast'], [7, 'leftspin'], [6, 'seam'], [10, 'legspin']],
    bat: 2, bowl: 4, sigma: 1.03, aggr: -0.07, acc: 0.08, pace: 0 },
};
export const TEAM_ORDER = ['HK', 'SS', 'DF', 'CS', 'GR', 'MP', 'PL', 'CK'];
export const teamOf = (id) => TEAMS[id] || null;
// A side by its id or its full name.
export function findTeam(x) { return TEAMS[x] || Object.values(TEAMS).find((t) => t.name === x) || null; }
export const surname = (name) => String(name || '').split(/\s+/).pop();

// The number on a man's back: his own, the same every game (1 .. 99, no two alike in a side).
export function shirtNumber(team, i) {
  const T = team && team.players ? team : findTeam(team);
  const used = new Set();
  let n = 7;
  for (let k = 0; k <= i && T; k++) {
    const s = T.players[k % T.players.length];
    let h = 17;
    for (let c = 0; c < s.length; c++) h = (h * 31 + s.charCodeAt(c)) >>> 0;
    n = 1 + (h % 99);
    while (used.has(n)) n = 1 + (n % 99);
    used.add(n);
  }
  return n;
}
