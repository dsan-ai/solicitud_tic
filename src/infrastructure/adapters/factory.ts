import { loadEnv } from '../../config/env';
import type { AppContainer } from '../../domain/ports/repositories';
import { createLocalContainer } from './local/localStore';
import { createSupabaseContainer } from './supabase/supabaseContainer';

export function createAppContainer(): AppContainer {
  const env = loadEnv();
  if (env.VITE_DATA_ADAPTER === 'supabase') {
    return createSupabaseContainer({
      url: env.VITE_SUPABASE_URL,
      anonKey: env.VITE_SUPABASE_ANON_KEY,
    });
  }
  return createLocalContainer('stic_v1');
}
