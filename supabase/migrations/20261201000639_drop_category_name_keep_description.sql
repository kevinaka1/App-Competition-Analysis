-- Keep the submitted category text only once. Existing description values are
-- preserved; the redundant and legacy category names are removed.
alter table public.categories drop column if exists name;
