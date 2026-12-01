-- Keep existing category row IDs while aligning fixture keys with the category schema.
update public.categories
set mock_id = 'category_' || substring(mock_id from 6)
where left(mock_id, 5) = 'idea_';
