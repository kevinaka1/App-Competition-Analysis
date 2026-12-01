-- Preserve the fixture user reference alongside the real UUID foreign key.
alter table public.categories add column if not exists mock_user_id text;

update public.categories as category
set mock_user_id = app_user.mock_id
from public.users as app_user
where category.user_id = app_user.id
  and category.mock_id is not null
  and app_user.mock_id is not null
  and category.mock_user_id is distinct from app_user.mock_id;
