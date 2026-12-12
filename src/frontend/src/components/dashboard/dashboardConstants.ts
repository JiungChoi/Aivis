// Shared constants for the dashboard timeline & news column.

/** Pixel height of one 30-minute timeline slot. */
export const SLOT_H = 28;

// ── 뉴스 탭 ──────────────────────────────────────────────────
export type NewsTab = '전체' | '경영·경제' | 'AI·에이전트' | '기술' | '글로벌';
export const NEWS_TABS: NewsTab[] = ['전체', '경영·경제', 'AI·에이전트', '기술', '글로벌'];

// ── 태그 색상 (뉴스) ─────────────────────────────────────────
export const TAG_COLORS: Record<string, string> = {
  미팅:    'bg-accent-bg text-accent',
  작업:    'bg-accent-bg text-accent',
  코드리뷰: 'bg-ok-bg text-ok',
  휴식:    'bg-white-6 text-text-3',
  개인:    'bg-warn-bg text-warn',
  기타:    'bg-white-6 text-text-2',
  AI:      'bg-accent-bg text-accent',
  경제:    'bg-warn-bg text-warn',
  경영:    'bg-warn-bg text-warn',
  에이전트: 'bg-accent-bg text-accent',
  기술:    'bg-ok-bg text-ok',
  글로벌:  'bg-white-6 text-text-2',
};
