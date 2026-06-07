import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Only instantiate when credentials are present — throws if called with empty strings
export const supabaseEnabled = !!(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY);

export const supabase: SupabaseClient | null = supabaseEnabled
  ? createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!)
  : null;
