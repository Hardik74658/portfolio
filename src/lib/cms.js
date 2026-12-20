import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

/**
 * Supabase-backed content store for the site and the private editor.
 * All site content lives in one row: public.content where key = 'main'.
 * Anyone can read it; only the admin account can write (enforced by RLS,
 * see supabase/setup.sql). Without env vars the site runs from the bundled
 * snapshot and the editor reports that it is not connected.
 */
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const ADMIN_EMAIL = import.meta.env.VITE_SUPABASE_ADMIN_EMAIL || 'admin@hardik21549.dev';
export const BUCKET = 'portfolio';
const ROW_KEY = 'main';

export const supabase = url && key
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'portfolio-admin-auth' } })
  : null;
export const cmsConfigured = Boolean(supabase);

const toContent = (row) => (row ? { data: row.data, updatedAt: new Date(row.updated_at).getTime() } : null);

export async function fetchContent() {
  const { data, error } = await supabase
    .from('content').select('data, updated_at').eq('key', ROW_KEY).maybeSingle();
  if (error) throw error;
  return toContent(data);
}

/**
 * Live saved content.
 * status: 'loading' | 'ready' | 'failed'; content: {data, updatedAt} | null (nothing saved).
 */
export function useLiveContent() {
  const [state, setState] = useState(() => ({ status: cmsConfigured ? 'loading' : 'failed', content: null }));

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    const load = () => fetchContent()
      .then((content) => { if (alive) setState({ status: 'ready', content }); })
      .catch(() => { if (alive) setState((s) => (s.status === 'ready' ? s : { status: 'failed', content: null })); });
    load();
    const channel = supabase
      .channel('content-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'content' }, load)
      .subscribe();
    return () => { alive = false; supabase.removeChannel(channel); };
  }, []);

  return state;
}

/** Current admin session: undefined while checking, null when signed out. */
export function useSession() {
  const [session, setSession] = useState(cmsConfigured ? undefined : null);
  useEffect(() => {
    if (!supabase) return undefined;
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

export async function signIn(password) {
  const { error } = await supabase.auth.signInWithPassword({ email: ADMIN_EMAIL, password });
  if (!error) return { ok: true };
  if (error.status === 429) return { ok: false, error: 'Too many attempts. Wait a few minutes and try again.' };
  if (/invalid login credentials/i.test(error.message)) return { ok: false, error: 'Wrong password.' };
  return { ok: false, error: error.message || 'Could not sign in' };
}

export async function signOut() {
  await supabase.auth.signOut();
}

async function requireSession() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Not signed in');
}

const authFailure = (error) => /jwt|row-level security|permission denied|not authorized/i.test(error?.message || '');

export async function saveContent(data) {
  if (!data || typeof data !== 'object') throw new Error('Nothing to save');
  await requireSession();
  const { error } = await supabase
    .from('content')
    .upsert({ key: ROW_KEY, data, updated_at: new Date().toISOString() });
  if (error) throw new Error(authFailure(error) ? 'Not signed in' : error.message);
}

export async function resetContent() {
  await requireSession();
  const { error } = await supabase.from('content').delete().eq('key', ROW_KEY);
  if (error) throw new Error(authFailure(error) ? 'Not signed in' : error.message);
}

export async function uploadFile(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('File is larger than 20 MB');
  await requireSession();
  const safe = (file.name || 'file').toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-60);
  const path = `uploads/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    cacheControl: '31536000',
  });
  if (error) throw new Error(authFailure(error) ? 'Not signed in' : error.message || 'Upload failed');
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
