import type { createClient } from "@/lib/supabase/client";

/**
 * Ger realtidsanslutningen den inloggades nyckel innan en kanal öppnas.
 *
 * En kanal som öppnas före det ansluts utan inloggning. Leverantören svarar ändå
 * "SUBSCRIBED", men RLS släpper inte fram en enda rad, så anslutningen ser frisk
 * ut och är tyst. Anropa därför alltid den här först, och öppna ingen kanal när
 * svaret är `false`.
 *
 * `setAuth()` anropas utan värde med flit: då hämtar biblioteket nyckeln själv
 * och förnyar den. Med ett värde slutar den förnyas när nyckeln går ut.
 */
export async function authorizeRealtime(supabase: ReturnType<typeof createClient>): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false;
    await supabase.realtime.setAuth();
    return true;
  } catch {
    return false;
  }
}
