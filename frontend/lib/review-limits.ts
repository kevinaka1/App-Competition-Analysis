export const REVIEW_STAR_SCORES = [1, 2, 3, 4, 5] as const;
export type ReviewStarScore = (typeof REVIEW_STAR_SCORES)[number];

export const MAX_REVIEWS_PER_STORE_PER_APP = 1_000;
export const MAX_COMBINED_REVIEWS_PER_APP = MAX_REVIEWS_PER_STORE_PER_APP * 2;
