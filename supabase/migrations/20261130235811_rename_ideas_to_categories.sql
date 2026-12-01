-- Categories are the user's market inputs now. Rename the existing tables and
-- foreign keys in place so saved categories and snapshots keep their UUIDs.
alter table public.ideas rename to categories;
alter table public.analyses rename column idea_id to category_id;

-- Older deployed projects added mock_idea_id outside the original schema
-- migration. Support both that schema and clean installs from migrations.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'analyses' and column_name = 'mock_idea_id'
  ) then
    alter table public.analyses rename column mock_idea_id to mock_category_id;
  else
    alter table public.analyses add column if not exists mock_category_id text;
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.categories'::regclass and conname = 'ideas_user_id_fkey'
  ) then
    alter table public.categories rename constraint ideas_user_id_fkey to categories_user_id_fkey;
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.analyses'::regclass and conname = 'analyses_idea_id_fkey'
  ) then
    alter table public.analyses rename constraint analyses_idea_id_fkey to analyses_category_id_fkey;
  end if;
end;
$$;

alter index if exists public.ideas_user_created_idx rename to categories_user_created_idx;
alter index if exists public.analyses_idea_created_idx rename to analyses_category_created_idx;

comment on table public.categories is 'A user-selected app category or market to analyze.';
comment on column public.analyses.category_id is 'The category this market analysis belongs to.';
