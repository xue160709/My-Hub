// =================================================================================
// Types based on PRD
// =================================================================================

export interface HistoryItem {
  url: string;
  title: string;
  visitCount: number;
  lastVisitTime: number;
}

export interface RecommendationItem
  extends Omit<HistoryItem, 'visitCount'> {
  /**
   * The number of unique days the item was visited within the specified time window.
   */
  visitsInWindow: number;
  recommendationKey?: string;
  subpages?: { url: string; title: string; visitsInWindow: number }[];
  /**
   * Whether this item is from bookmarks
   */
  isBookmark?: boolean;
  /**
   * Tags associated with the bookmark (only for bookmark items)
   */
  tags?: string[];
}

export interface SortOrder {
  key: 'dateAdded' | 'dateLastUsed' | 'title';
  order: 'asc' | 'desc';
}

export interface WebCombo {
  id: string;
  title: string;
  urls: string[];
}