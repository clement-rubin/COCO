import { createClient } from '@supabase/supabase-js'

// Client à clé secrète, réservé aux routes API : ne jamais l'importer côté navigateur.
// Même variables que pages/api/recipe-likes.js.
export function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Supabase credentials are not configured')

  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}
