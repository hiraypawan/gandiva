// The twelve shastra astras, bound to 1..9, 0, -, =.
// Each entry is display data (name, colours, lore, radius) plus its family
// `kind` — the actual behaviour lives in powers.js.

export const ASTRA_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];

export const ASTRAS = [
  {
    id: 'agni', name: 'Agneyastra', deva: 'Agni', color: 0xff6a1e, color2: 0xffd24a,
    radius: 7.5, duration: 2.2,
    lore: 'The fire weapon: a line of flame that answers the arrow.',
    kind: 'burst',
  },
  {
    id: 'varuna', name: 'Varunastra', deva: 'Varuna', color: 0x3fa7ff, color2: 0xbfe8ff,
    radius: 6.5, duration: 1.8,
    lore: 'The water weapon: it drowns fire and drives back what it touches.',
    kind: 'burst',
  },
  {
    id: 'vayu', name: 'Vayavyastra', deva: 'Vayu', color: 0xbfe6d9, color2: 0xffffff,
    radius: 9, duration: 2.5,
    lore: 'The wind weapon: it scatters arrows and casts dust in the eye.',
    kind: 'cone',
  },
  {
    id: 'naga', name: 'Nagastra', deva: 'Nagas', color: 0x54d16b, color2: 0xd8ffcf,
    radius: 3, duration: 3.5,
    lore: 'The serpent weapon: the arrow turns in the air and binds its mark.',
    kind: 'homing',
  },
  {
    id: 'gandharva', name: 'Gandharvastra', deva: 'Gandharvas', color: 0xc58bff, color2: 0xffe1ff,
    radius: 8, duration: 4,
    lore: 'The illusion weapon: false sights and false sounds.',
    kind: 'field',
  },
  {
    id: 'sammohana', name: 'Sammohanastra', deva: 'Sammohana', color: 0xffd0e6, color2: 0xfff6fb,
    radius: 8.5, duration: 2,
    lore: 'The stupefying weapon: it stills the mind it falls on.',
    kind: 'field',
  },
  {
    id: 'indra', name: 'Aindrastra', deva: 'Indra', color: 0x8fb4ff, color2: 0xffffff,
    radius: 6, duration: 1.4,
    lore: 'The thunderbolt: the sky comes down in arcs of light.',
    kind: 'chain',
  },
  {
    id: 'brahma', name: 'Brahmastra', deva: 'Brahma', color: 0xffe9b0, color2: 0xffffff,
    radius: 11, duration: 8,
    lore: 'The weapon of Brahma: its charge is long, and its light is not.',
    kind: 'nuke',
  },
  {
    id: 'rudra', name: 'Rudrastra', deva: 'Rudra', color: 0xff3b30, color2: 0xffb199,
    radius: 10, duration: 6,
    lore: 'The storm weapon: the field itself becomes his roar.',
    kind: 'storm',
  },
  {
    id: 'anjalika', name: 'Anjalika', deva: 'the finisher', color: 0xffc94a, color2: 0xfff4cf,
    radius: 4, duration: 3,
    lore: 'The arrow of the ending. Only when the enemy is spent.',
    kind: 'execute',
  },
  {
    id: 'pashupata', name: 'Pashupatastra', deva: 'Shiva', color: 0x9d6bff, color2: 0xffe9c9,
    radius: 14, duration: 5,
    lore: 'The ultimate weapon of Shiva: one use in a battle.',
    kind: 'ultimate',
  },
  {
    id: 'brahmashira', name: 'Brahmashira', deva: 'Brahma', color: 0xff8a5c, color2: 0xffffff,
    radius: 12, duration: 4,
    lore: 'The last resort: it takes from you as it takes from all.',
    kind: 'nuke',
  },
];
