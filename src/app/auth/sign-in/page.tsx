"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { authClient } from "@/lib/auth-client";

export default function SignIn() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    void authClient.getSession().then(({ data, error }) => {
      if (active && !error && data?.user) router.replace("/");
    }).catch(() => {
      // A failed initial check still lets the user try signing in.
    });
    return () => { active = false; };
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!window.isSecureContext) {
      setError("Abre el sistema mediante HTTPS para iniciar sesión. Si estás en la computadora donde se ejecuta, puedes usar localhost.");
      return;
    }

    const form = new FormData(event.currentTarget);
    setError("");
    setPending(true);
    try {
      const result = await authClient.signIn.email({
        email: String(form.get("email")),
        password: String(form.get("password")),
      });
      if (result.error) {
        setError("No se pudo iniciar sesión. Comprueba tus datos.");
        return;
      }
      if (result.data?.redirect) return;

      const { data: session, error: sessionError } = await authClient.getSession();
      if (sessionError || !session?.user) {
        setError("No se pudo confirmar la sesión. Inténtalo nuevamente.");
        return;
      }
      router.replace("/");
    } catch {
      setError("No se pudo conectar. Inténtalo nuevamente.");
    } finally { setPending(false); }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-cream via-brand-pink-light to-brand-primary/35 p-6">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4 rounded-3xl border border-brand-gold/30 bg-white p-8 shadow-lg shadow-brand-gold/10">
        <Image src="/Logo.png" alt="Latina's Design" width={140} height={128} className="mx-auto h-28 w-auto object-contain" priority />
        <h1 className="text-center text-2xl font-bold tracking-tight text-zinc-950">Iniciar sesión</h1>
        <label className="flex flex-col gap-1 text-sm text-zinc-700">Correo
          <input name="email" type="email" required autoComplete="email" className="rounded-lg border border-zinc-300 p-2.5 text-sm focus:border-brand-gold focus:outline-none focus:ring-1 focus:ring-brand-gold" />
        </label>
        <label className="flex flex-col gap-1 text-sm text-zinc-700">Contraseña
          <input name="password" type="password" required autoComplete="current-password" className="rounded-lg border border-zinc-300 p-2.5 text-sm focus:border-brand-gold focus:outline-none focus:ring-1 focus:ring-brand-gold" />
        </label>
        <Link href="/auth/forgot-password" className="self-end text-sm font-medium text-zinc-700 underline-offset-4 hover:text-brand-pink-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">
          ¿Olvidaste tu contraseña?
        </Link>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={pending} className="rounded-xl bg-gradient-to-r from-[#d4af37] via-brand-gold to-[#b89146] px-4 py-3 font-semibold text-brand-gold-text border border-[#c6a15b] shadow-sm transition hover:brightness-105 active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2 disabled:opacity-50">{pending ? "Ingresando..." : "Ingresar"}</button>
      </form>
    </main>
  );
}
