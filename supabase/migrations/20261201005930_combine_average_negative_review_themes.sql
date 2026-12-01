alter table public.review_themes
  drop constraint if exists review_themes_sentiment_check;

update public.review_themes
set sentiment = 'combined'
where sentiment in ('average', 'negative');

alter table public.review_themes
  add constraint review_themes_sentiment_check
  check (sentiment = 'combined');

update public.analyses a
set sentiment_group_count = case
  when exists (
    select 1
    from public.review_themes rt
    where rt.analysis_id = a.id
  ) then 1
  else 0
end;
