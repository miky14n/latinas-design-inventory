import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/server/auth";
import { requireGestionUsuarios } from "@/app/api/usuarios/_lib/service";

export const instant = false;

const accesos = [
  {
    href: "/catalogo/productos",
    nombre: "Productos y existencias",
    descripcion: "Consulta productos, tallas, colores y unidades disponibles por ubicación.",
    accion: "Ver productos",
  },
  {
    href: "/inventario/recepciones",
    nombre: "Recepción de mercadería",
    descripcion: "Registra la mercadería que llega al almacén central.",
    accion: "Registrar recepción",
  },
  {
    href: "/inventario/traspasos",
    nombre: "Traspasos entre ubicaciones",
    descripcion: "Envía mercadería y confirma su recepción en destino.",
    accion: "Ver traspasos",
  },
  {
    href: "/catalogo/configuracion",
    nombre: "Configuración del catálogo",
    descripcion: "Administra marcas, categorías, tallas y colores.",
    accion: "Abrir configuración",
  },
];

export default function Home() {
  return <Suspense fallback={<main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10"><p role="status" className="text-sm text-zinc-500">Cargando inicio…</p></main>}>
    <InicioAutenticado />
  </Suspense>;
}

async function InicioAutenticado() {
  await connection();
  const { data, error } = await auth.getSession();
  if (error || !data?.user) redirect("/auth/sign-in");

  let puedeGestionarUsuarios = false;
  try {
    await requireGestionUsuarios();
    puedeGestionarUsuarios = true;
  } catch {
    puedeGestionarUsuarios = false;
  }

  return <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
    <section className="relative overflow-hidden rounded-3xl border border-brand-gold/30 bg-gradient-to-br from-brand-cream via-brand-cream-light to-brand-primary/40 p-6 text-zinc-900 shadow-sm sm:p-10">
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 h-64 w-64 rounded-full border border-brand-gold/20 sm:h-80 sm:w-80" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-20 h-56 w-56 rounded-full border border-brand-gold/15" />
      <div className="relative max-w-2xl">
      <p className="inline-flex items-center gap-2 rounded-full border border-brand-gold/40 bg-white/90 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-brand-gold-dark shadow-xs"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand-gold" /> Latina&apos;s Design · Inventario</p>
      <h1 className="mt-5 text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl">Hola, bienvenida</h1>
      <p className="mt-3 max-w-xl text-sm leading-6 text-zinc-600 sm:text-base">
        Consulta tus productos y registra la mercadería que llega al almacén central.
      </p>
      <Link href="/catalogo/productos" className="mt-6 inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] via-brand-gold to-[#b89146] px-5 py-3 text-sm font-semibold text-brand-gold-text shadow-sm transition hover:brightness-105 active:brightness-95 border border-[#c6a15b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2">
        Consultar productos <span aria-hidden="true">→</span>
      </Link>
      </div>
    </section>

    <section aria-labelledby="accesos-heading">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-gold-dark">Tu espacio de trabajo</p>
      <h2 id="accesos-heading" className="mt-1 text-2xl font-bold tracking-tight text-zinc-950">Accesos rápidos</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accesos.map((acceso, index) => <Link key={acceso.href} href={acceso.href}
          className="group flex min-h-52 flex-col rounded-2xl border border-brand-gold/25 bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:border-brand-gold hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">
          <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-primary text-sm font-bold text-brand-pink-dark border border-brand-primary/70">{String(index + 1).padStart(2, "0")}</span>
          <h3 className="text-base font-semibold text-zinc-950">{acceso.nombre}</h3>
          <p className="mt-2 flex-1 text-sm leading-6 text-zinc-600">{acceso.descripcion}</p>
          <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-gold-dark group-hover:text-brand-pink-dark transition-colors">{acceso.accion} <span aria-hidden="true" className="inline-block transition group-hover:translate-x-1">→</span></span>
        </Link>)}
        {puedeGestionarUsuarios && <Link href="/admin/usuarios"
          className="group flex min-h-52 flex-col rounded-2xl border border-brand-gold/25 bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:border-brand-gold hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">
          <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-primary text-sm font-bold text-brand-pink-dark border border-brand-primary/70">05</span>
          <h3 className="text-base font-semibold text-zinc-950">Gestión de usuarios</h3>
          <p className="mt-2 flex-1 text-sm leading-6 text-zinc-600">Administra cuentas, roles y asignaciones a tiendas.</p>
          <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-gold-dark group-hover:text-brand-pink-dark transition-colors">Ver usuarios <span aria-hidden="true" className="inline-block transition group-hover:translate-x-1">→</span></span>
        </Link>}
      </div>
    </section>
  </main>;
}
