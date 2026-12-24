import { describe, expect, it } from 'vitest';
import { parse } from '../src/chess';
import { isSet, moveTile, reconcile, removeAt } from '../src/ui/chess/layout';

const [a, b, c, d] = parse('Ar Ey Cg Sw');

describe('arranging your chess hand', () => {
  it('moves a tile within a group, both ways', () => {
    expect(moveTile([[a, b, c]], { group: 0, index: 0 }, { to: 'group', group: 0, index: 3 })).toEqual([[b, c, a]]);
    expect(moveTile([[a, b, c]], { group: 0, index: 2 }, { to: 'group', group: 0, index: 0 })).toEqual([[c, a, b]]);
    expect(moveTile([[a, b, c]], { group: 0, index: 1 }, { to: 'group', group: 0, index: 2 })).toEqual([[a, b, c]]);
  });

  it('moves a tile to another group or a new one, and drops empty groups', () => {
    expect(moveTile([[a, b], [c]], { group: 1, index: 0 }, { to: 'group', group: 0, index: 1 })).toEqual([[a, c, b]]);
    expect(moveTile([[a, b], [c]], { group: 0, index: 1 }, { to: 'new', at: 2 })).toEqual([[a], [c], [b]]);
  });

  it('throws the copy you tapped, and keeps up with the hand', () => {
    expect(removeAt([[a, b], [a, c]], { group: 1, index: 0 })).toEqual([[a, b], [c]]);
    // b was claimed for a set, d was drawn; your groups stay as they were.
    expect(reconcile([[a, b], [c, a]], [a, a, c, d]).groups).toEqual([[a], [c, a], [d]]);
  });

  it('a new tile joins its group, and the one just drawn waits at the end until your turn is over', () => {
    const groups = (text: string) => text.split('|').map((g) => parse(g));
    // Sean's hand of 2026-12-24: the green cannon goes in with the cannons, the elephant just drawn stands apart.
    const mine = groups('Gr Gg Gw|Cr Cg Cw|Hr Hr Hy Hw Hw|Pr Py Pw|Sy Sg');
    const [Pg, Eg] = parse('Pg Eg');
    const hand = [...mine.flat(), Pg, Eg];
    const turn = reconcile(mine, hand, Eg);
    expect(turn.waiting).toBe(true);
    expect(turn.groups).toEqual([...groups('Gr Gg Gw|Cr Cg Cw|Hr Hr Hy Hw Hw|Pr Py Pg Pw|Sy Sg'), [Eg]]);
    // Finishing a set comes first, even a line; a group you put it in yourself is left alone.
    expect(reconcile(groups('Pr Py|Cg Hg'), parse('Pr Py Cg Hg Pg')).groups).toEqual(groups('Pr Py Pg|Cg Hg'));
    expect(reconcile(groups('Pr Pr|Cg Hg'), parse('Pr Pr Cg Hg Pg')).groups).toEqual(groups('Pr Pr|Cg Hg Pg'));
    expect(reconcile(groups('Sy Eg|Er'), parse('Sy Eg Er'), Eg)).toEqual({ groups: groups('Sy Eg|Er'), waiting: false });
  });

  it('knows a finished set', () => {
    for (const s of ['Ar Ar', 'Ar Ar Ar', 'Ar Ay Ag', 'Ar Ay Ag Aw', 'Gr Ar Er', 'Er Gr Ar', 'Hy Py Cy', 'Gw']) expect(isSet(parse(s)), s).toBe(true);
    for (const s of ['Ar', 'Ar Ay', 'Ar Ar Ay', 'Gr Ar Ey', 'Sr Sr Sr Sy', 'Ar Ay Ag Aw Aw']) expect(isSet(parse(s)), s).toBe(false);
  });
});
