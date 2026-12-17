import type { Profile } from './types';
import { displayName } from './format';

/** Split an update's text into plain text, @mentions and links, for display. */
export type Piece = { kind: 'text' | 'mention' | 'link'; text: string; person?: Profile };

export function renderPieces(body: string, mentions: string[], people: Profile[]): Piece[] {
  const named = people
    .filter((p) => mentions.includes(p.id))
    .map((p) => ({ p, tag: '@' + displayName(p) }))
    .sort((a, b) => b.tag.length - a.tag.length);
  const out: Piece[] = [];
  const url = /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g;
  let i = 0;
  while (i < body.length) {
    const hit = named.find((n) => body.startsWith(n.tag, i));
    if (hit) {
      out.push({ kind: 'mention', text: hit.tag, person: hit.p });
      i += hit.tag.length;
      continue;
    }
    url.lastIndex = i;
    const m = url.exec(body);
    if (m && m.index === i) {
      out.push({ kind: 'link', text: m[0] });
      i += m[0].length;
      continue;
    }
    const last = out[out.length - 1];
    if (last && last.kind === 'text') last.text += body[i];
    else out.push({ kind: 'text', text: body[i] });
    i++;
  }
  return out;
}

/** Ids of people whose "@Name" still appears in the text. */
export function mentionedIds(body: string, picked: string[], people: Profile[]): string[] {
  return picked.filter((id, idx) => picked.indexOf(id) === idx && body.includes('@' + displayName(people.find((p) => p.id === id))));
}
