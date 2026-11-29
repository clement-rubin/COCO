import { supabase } from '../lib/supabase'

/**
 * fetch() vers nos routes API en ajoutant le jeton de session Supabase de
 * l'utilisateur connecté (Authorization: Bearer …).
 *
 * Les écritures sur /api/recipes (POST / PUT / DELETE) l'exigent : l'API
 * vérifie ce jeton et n'accepte plus un user_id passé dans la requête.
 */
export async function authFetch(url, options = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token

  const headers = new Headers(options.headers || {})
  if (token) headers.set('Authorization', `Bearer ${token}`)

  return fetch(url, { ...options, headers })
}

export default authFetch
