import type { Metadata } from "next";
import { unsubscribe } from "@/app/actions/unsubscribe";
import { marketingEmailSender } from "@/lib/email/unsubscribe";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Avregistrera e-post", robots: { index: false }, referrer: "no-referrer" };

// Länken ändrar ingenting när den öppnas: e-postfilter öppnar länkar på egen hand.
export default async function UnsubscribePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ klart?: string }> }) {
  const [{ id }, { klart }] = await Promise.all([params, searchParams]);
  const sender = await marketingEmailSender(id);
  if (!sender) return <><h1>Länken gäller inte</h1><p>Öppna länken direkt från mejlet. Går det inte ändå, svara på mejlet och be avsändaren att sluta.</p></>;
  if (klart) return <><h1>Du är avregistrerad</h1><p>{sender} skickar inte fler reklammejl till dig. Avtal och svar på dina egna ärenden kan fortfarande komma.</p></>;
  return <>
    <h1>Vill du sluta få reklam från {sender}?</h1>
    <p>Avtal och svar på dina egna ärenden kan fortfarande komma.</p>
    <form action={unsubscribe}><input type="hidden" name="id" value={id} /><button className="button button-primary">Ja, avregistrera mig</button></form>
  </>;
}
