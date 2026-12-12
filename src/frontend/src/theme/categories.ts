import type { ScheduleCategory } from '../services/scheduleService';

export interface CategoryMeta {
  /** Label used in the time-analysis donut chart (distinct from the picker label). */
  chartLabel: string;
  /** Solid color used in the donut chart. */
  chartColor: string;
  /** Colors for a schedule block on the timeline. */
  block: { bg: string; border: string; text: string };
}

// Category colors come from fixed chart slots (src/styles/app-tokens.css → @aivis/ui-tokens --chart-cat-*).
// Block tints are derived with color-mix so every value stays a token reference.
function meta(chartLabel: string, token: string, bgPct = 15, borderPct = 35): CategoryMeta {
  const c = `var(${token})`;
  return {
    chartLabel,
    chartColor: c,
    block: {
      bg: `color-mix(in srgb, ${c} ${bgPct}%, transparent)`,
      border: `color-mix(in srgb, ${c} ${borderPct}%, transparent)`,
      text: `color-mix(in srgb, ${c} 55%, var(--text-1))`,
    },
  };
}

/** Single source of truth for schedule-category visuals (timeline + chart). */
export const CATEGORY_META: Record<ScheduleCategory, CategoryMeta> = {
  Meeting: meta('미팅', '--cat-meeting'),
  Work: meta('집중 작업', '--cat-work'),
  CodeReview: meta('코드리뷰', '--cat-review'),
  Rest: meta('휴식', '--cat-rest', 40, 70),
  Personal: meta('개인', '--cat-personal', 12, 30),
  Other: meta('기타', '--cat-other', 10, 25),
};

/** Timeline block colors by category, with an Other fallback. */
export function categoryBlock(category: string) {
  return (CATEGORY_META[category as ScheduleCategory] ?? CATEGORY_META.Other).block;
}
