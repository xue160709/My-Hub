export interface SearchResultItem {
  type: 'history' | 'bookmark';
  url: string;
  title: string;
  tags?: string[];
  dateAdded?: number;
  lastVisitTime?: number;
  visitCount?: number;
}
