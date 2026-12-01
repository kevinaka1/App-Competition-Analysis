import { NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getAuthenticatedProfile } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const auth = await getAuthenticatedProfile();
    if (!auth) return NextResponse.json({ history: [] });
    const userId = auth.profile.id;
    const supabase = getSupabase();
    const { data: categories, error: categoriesError } = await supabase.from('categories').select('id,description,created_at').eq('user_id', userId);
    if (categoriesError) throw categoriesError;
    if (!categories.length) return NextResponse.json({ history: [] });

    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const { data: analyses, error: analysesError } = await supabase
      .from('analyses').select('id,category_id,created_at').in('category_id', [...categoryById.keys()]).order('created_at', { ascending: false });
    if (analysesError) throw analysesError;

    const history = analyses.flatMap((analysis) => {
      const category = categoryById.get(analysis.category_id);
      return category ? [{ analysisId: analysis.id, categoryId: category.id, description: category.description, createdAt: analysis.created_at }] : [];
    });
    return NextResponse.json({ history });
  } catch (error) {
    console.error('Could not load this user’s history from Supabase.', error);
    return NextResponse.json({ error: 'Could not load this user’s history from Supabase.' }, { status: 500 });
  }
}
