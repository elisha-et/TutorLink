import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Missing Supabase environment variables. Check your .env file.')
  console.error('VITE_SUPABASE_URL:', supabaseUrl ? 'Set' : 'Missing')
  console.error('VITE_SUPABASE_ANON_KEY:', supabaseAnonKey ? 'Set' : 'Missing')
}

// Read callback parameters before the SDK consumes the URL fragment.
const recoveryHash = window.location.pathname === '/reset-password'
  ? new URLSearchParams(window.location.hash.slice(1)) : null
export const supabase = supabaseUrl && supabaseAnonKey 
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { detectSessionInUrl: window.location.pathname !== '/auth/microsoft/return' },
      global: { headers: { 'X-Client-Info': 'tutorlink-web/2' } },
    })
  : null

// Require an actual recovery callback, never infer one from missing profile data.
async function recover() {
  if (!supabase || !recoveryHash || import.meta.env.VITE_REVIEW_MODE === 'true') return null
  const query = new URLSearchParams(window.location.search)
  if (query.get('type') === 'recovery' && query.get('token_hash')) {
    window.history.replaceState(null, '', '/reset-password')
    const {data, error} = await supabase.auth.verifyOtp({
      type: 'recovery', token_hash: query.get('token_hash'),
    })
    return !error && data.session ? data.session.user.id : null
  }
  const token = recoveryHash.get('access_token')
  if (!token || recoveryHash.get('type') !== 'recovery') return null
  const {data, error} = await supabase.auth.getSession()
  recoveryHash.delete('access_token')
  recoveryHash.delete('refresh_token')
  return !error && data.session?.access_token === token ? data.session.user.id : null
}

export const recoveryUser = recover().catch(() => null)


export const pilot=import.meta.env.VITE_MICROSOFT_PILOT==="true" &&
  import.meta.env.VITE_REVIEW_MODE==="true" &&
  supabaseUrl==="https://cvxwhrsmvsyowyyhpppf.supabase.co" &&
  import.meta.env.VITE_API_URL==="https://tutorlink-review-yyhpppf.onrender.com";
