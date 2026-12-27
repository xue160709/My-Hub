import { destination, recommendationUrl, webUrl } from './home';
import type { RecommendationItem } from '../pages/newtab/types';

export const spaces = ['work', 'rest'] as const;
export type Space = typeof spaces[number];
export type HomeView = 'overview' | Space;
export const viewNames = { overview: '总览', work: '工作', rest: '休息' };

type Link = { url: string; title: string };
export type SavedPage = Link & { subpages?: Link[] };
export type SpaceCard = { comboId: string } | SavedPage;
export type Placement = { card: SpaceCard; space: Space };

export function pageCard(item: Link & Pick<RecommendationItem, 'subpages'>): SavedPage {
  // Keep only the links the user chose, never stale visit counts or bookmark state.
  return {
    url: item.url, title: item.title,
    subpages: item.subpages?.map(({ url, title }) => ({ url, title })),
  };
}

export function cardKey(card: SpaceCard) {
  if ('comboId' in card) return 'combo:' + card.comboId;
  const url = recommendationUrl(card.url);
  // A grouped recommendation can change its leading page. An individual
  // search result, on the other hand, only represents that specific URL.
  return card.subpages ? destination(url, card.title).key : url;
}

function validLink(value: unknown): value is Link {
  return !!value && typeof value === 'object' && 'title' in value && typeof value.title === 'string'
    && 'url' in value && typeof value.url === 'string' && !!webUrl(value.url);
}

export function readPlacements(raw: string | null): Placement[] {
  if (!raw) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('Invalid spaces');
  const seen = new Set<string>();
  for (const row of rows) {
    const card = row?.card;
    if (!spaces.includes(row?.space) || !card || typeof card !== 'object' ||
        ('comboId' in card ? typeof card.comboId !== 'string' || !card.comboId :
          !validLink(card) || ('subpages' in card && (!Array.isArray(card.subpages) || !card.subpages.every(validLink))))) {
      throw new Error('Invalid card');
    }
    const key = cardKey(card);
    if (seen.has(key)) throw new Error('Duplicate card');
    seen.add(key);
  }
  return rows;
}

export function placeCard(rows: Placement[], card: SpaceCard, space?: Space) {
  const key = cardKey(card);
  const index = rows.findIndex(row => cardKey(row.card) === key);
  if (rows[index]?.space === space) return rows;
  if (!space) return rows.filter((_, i) => i !== index);
  if (index === -1) return [{ card, space }, ...rows];
  return rows.map((row, i) => i === index ? { ...row, space } : row);
}
