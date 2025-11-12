// Temporary debug
// console.log('VITE_SUPABASE_URL =', import.meta.env.VITE_SUPABASE_URL);

// src/supabase.ts
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL!,        // from your .env
  import.meta.env.VITE_SUPABASE_ANON_KEY!    // from your .env
);

