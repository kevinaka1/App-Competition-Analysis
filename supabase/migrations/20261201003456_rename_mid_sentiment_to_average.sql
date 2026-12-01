alter table public.review_themes
  drop constraint if exists review_themes_sentiment_check;

update public.review_themes
set mock_id = replace(mock_id, '_mid_', '_average_')
where mock_id is not null and position('_mid_' in mock_id) > 0;

update public.review_themes
set sentiment = 'average'
where sentiment = 'mid';

alter table public.review_themes
  add constraint review_themes_sentiment_check
  check (sentiment in ('average', 'negative'));
