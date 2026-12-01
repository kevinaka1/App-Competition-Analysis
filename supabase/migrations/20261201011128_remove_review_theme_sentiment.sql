set local lock_timeout = '5s';

drop index if exists public.review_themes_competitor_sentiment_idx;

alter table public.review_themes
  drop constraint if exists review_themes_sentiment_check;

alter table public.review_themes
  drop column if exists sentiment;

comment on table public.review_themes is 'An app-specific summary of a review cluster in a saved market analysis.';
comment on column public.review_themes.analysis_competitor_id is 'Competitor app whose reviews produced this theme. Null only for older analysis-wide theme rows.';
comment on table public.review_cluster_reviews is 'Recent store reviews assigned to a specific review theme in a saved analysis.';
