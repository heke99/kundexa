import { NextResponse } from "next/server";
import { unsubscribeMarketingEmail } from "@/lib/email/unsubscribe";

type Context = { params: Promise<{ id: string }> };

/** E-postprogrammets egen avregistreringsknapp (List-Unsubscribe-Post, RFC 8058). */
export async function POST(_request: Request, { params }: Context) {
  const sender = await unsubscribeMarketingEmail((await params).id);
  return NextResponse.json({ unsubscribed: Boolean(sender) }, { status: sender ? 200 : 404, headers: { "cache-control": "no-store" } });
}

export async function GET(request: Request, { params }: Context) {
  return NextResponse.redirect(new URL(`/avregistrera/${encodeURIComponent((await params).id)}`, request.url));
}
