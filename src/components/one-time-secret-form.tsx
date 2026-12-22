"use client";

import { useActionState } from "react";

export type OneTimeSecret = { secret: string } | null;
export type OneTimeSecretAction = (previous: OneTimeSecret, form: FormData) => Promise<OneTimeSecret>;

/** Visas en gång, i svaret på formuläret. I adressen hamnade hemligheten i historiken och i serverns loggar. */
export function OneTimeSecretNotice({ label, value }: { label: string; value: OneTimeSecret }) {
  return value ? <div className="notice warning" role="status"><strong>{label}</strong> <code style={{ overflowWrap: "anywhere" }}>{value.secret}</code><br />Den visas bara en gång.</div> : null;
}

export function OneTimeSecretForm({ action, label, children }: { action: OneTimeSecretAction; label: string; children: React.ReactNode }) {
  const [state, submit] = useActionState(action, null);
  return <form action={submit} className="form-stack"><OneTimeSecretNotice label={label} value={state} />{children}</form>;
}
