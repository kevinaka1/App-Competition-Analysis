alter table public.review_themes
  drop constraint if exists review_themes_sentiment_check;

update public.review_themes
set mock_id = replace(mock_id, '_average_', '_mid_')
where mock_id is not null and position('_average_' in mock_id) > 0;

update public.review_themes
set sentiment = 'mid'
where sentiment = 'average';

delete from public.review_themes
where sentiment = 'positive';

alter table public.review_themes
  add constraint review_themes_sentiment_check
  check (sentiment in ('mid', 'negative'));

update public.analyses as analysis
set sentiment_group_count = coalesce((
      select count(distinct theme.sentiment)::integer
      from public.review_themes as theme
      where theme.analysis_id = analysis.id
    ), 0),
    reviews_scanned_count = coalesce(nullif((
      select sum(theme.mentions)::integer
      from public.review_themes as theme
      where theme.analysis_id = analysis.id
    ), 0), analysis.reviews_scanned_count);
