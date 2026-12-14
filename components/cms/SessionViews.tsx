"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { cmsRequest } from "./request";
import { Action, Field, Notice } from "@/lib/shared-cms/react";

export function Login() {
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    submitting.current = true; setBusy(true); setError("");
    try {
      await cmsRequest("/api/cms/cms-users/login", { method: "POST", body: JSON.stringify({ email: data.get("email"), password: data.get("password") }) });
      // Reload server-rendered authentication after receiving HttpOnly cookies.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      form.reset(); window.location.assign("/cms");
    } catch (error) { setError((error as Error).message); submitting.current = false; setBusy(false); }
  }
  return <main className="cms-session"><form onSubmit={submit}>
    <h1>Arnaud Belec</h1><h2>Sign in</h2>
    <Field label="Email"><input name="email" type="email" autoComplete="username" required disabled={busy} /></Field>
    <Field label="Password"><input name="password" type="password" autoComplete="current-password" required disabled={busy} /></Field>
    {error ? <Notice error>{error}</Notice> : null}
    <Action tone="primary" type="submit" disabled={busy} loading={busy} loadingLabel="Signing in…">Sign in</Action>
    <Link href="/">Back to photographs</Link>
  </form></main>;
}

export function LogoutButton() { return <Link href="/cms/logout">Sign out</Link>; }
export function Logout() {
  const [error, setError] = useState("");
  useEffect(() => {
    cmsRequest("/api/cms/cms-users/logout", { method: "POST" }).then(() => window.location.replace("/cms/login")).catch(() => setError("Could not sign out. Reload to try again."));
  }, []);
  return <main className="cms-session"><p role={error ? "alert" : "status"}>{error || "Signing out…"}</p></main>;
}
