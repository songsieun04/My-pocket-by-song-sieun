import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * 서버 전용 Supabase 클라이언트 (service_role 키 사용 → RLS 우회).
 * 절대 클라이언트 컴포넌트에서 import 하지 마세요. `server-only` 가 빌드 단계에서 막아줍니다.
 */
let client: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 환경변수가 설정되지 않았습니다 (.env.local 확인)");
  }
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}
