import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getAuthenticatedProfile } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(request: NextRequest) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (typeof payload !== 'object' || payload === null) {
    return NextResponse.json({ error: 'Request body must include categoryId.' }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const categoryId = typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
  if (!uuidPattern.test(categoryId)) return NextResponse.json({ error: 'A valid categoryId UUID is required.' }, { status: 400 });

  try {
    const auth = await getAuthenticatedProfile();
    if (!auth) return NextResponse.json({ error: 'You must sign in to continue.' }, { status: 401 });
    const { data, error } = await getSupabase()
      .from('categories')
      .delete()
      .eq('id', categoryId)
      .eq('user_id', auth.profile.id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'The category was not found for this user.' }, { status: 404 });
    return NextResponse.json({ deleted: true, categoryId: data.id });
  } catch (error) {
    console.error('Could not delete the selected category from Supabase.', error);
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
      return NextResponse.json({
        error: 'This category still has saved analyses. Apply the category migration, then try again.',
      }, { status: 409 });
    }
    return NextResponse.json({ error: 'Could not delete this category. Please try again.' }, { status: 500 });
  }
}
