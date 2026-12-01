update public.categories
set description = case mock_id
  when 'category_alex_meal' then 'Meal Planning'
  when 'category_alex_fitness' then 'Fitness'
  when 'category_maya_budget' then 'Budgeting'
  when 'category_jordan_general' then 'Daily Routines'
  else description
end
where mock_id in (
  'category_alex_meal',
  'category_alex_fitness',
  'category_maya_budget',
  'category_jordan_general'
);
