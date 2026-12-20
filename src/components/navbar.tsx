"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

const NAV_ITEMS = [
  { label: "Inicio", href: "/", active: (pathname: string) => pathname === "/" },
  { label: "Ventas", href: "/ventas", active: (pathname: string) => pathname === "/ventas" },
  {
    label: "Productos",
    href: "/catalogo/productos",
    active: (pathname: string) => pathname.startsWith("/catalogo/productos"),
  },
  { label: "Configuración del catálogo", href: "/catalogo/configuracion", active: (pathname: string) => pathname.startsWith("/catalogo/configuracion") },
  { label: "Recepción de mercadería", href: "/inventario/recepciones", active: (pathname: string) => pathname === "/inventario/recepciones" },
  { label: "Traspasos", href: "/inventario/traspasos", active: (pathname: string) => pathname === "/inventario/traspasos" },
];

type Perfil = { nombre: string; correo: string; rol: string | null; tienda: string | null };

export function Navbar({ canManageUsers = false, canManageCash = false, perfil = null }: { canManageUsers?: boolean; canManageCash?: boolean; perfil?: Perfil | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const [perfilAbierto, setPerfilAbierto] = useState(false);
  const perfilRef = useRef<HTMLDivElement>(null);
  const botonPerfil = useRef<HTMLButtonElement>(null);
  const [cerrando, setCerrando] = useState(false);
  const [error, setError] = useState("");
  const pathname = usePathname();
  const gestion = [
    { visible: canManageCash, label: "Cajas", href: "/admin/cajas", active: (path: string) => path === "/admin/cajas" },
  ].filter(item => item.visible);
  const navItems = [...NAV_ITEMS, ...gestion];

  useEffect(() => {
    if (!perfilAbierto) return;
    function fuera(event: PointerEvent) {
      if (!perfilRef.current?.contains(event.target as Node)) setPerfilAbierto(false);
    }
    function teclado(event: KeyboardEvent) {
      if (event.key === "Escape" && !cerrando) {
        setPerfilAbierto(false);
        botonPerfil.current?.focus();
      }
    }
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", teclado);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", teclado);
    };
  }, [perfilAbierto, cerrando]);

  if (pathname.startsWith("/auth/")) return null;

  async function cerrarSesion() {
    if (cerrando) return;
    setCerrando(true);
    setError("");
    try {
      const { error } = await authClient.signOut();
      if (error) throw error;
      window.location.replace("/auth/sign-in");
    } catch {
      setError("No se pudo cerrar la sesión. Inténtalo de nuevo.");
      setCerrando(false);
    }
  }

  return (
    <header className="sticky top-0 z-50 w-full border-b border-brand-gold/30 bg-white/95 shadow-xs backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2"
          aria-label="Latina's Design, inicio"
        >
          <Image src="/Logo.png" alt="" width={52} height={48} className="h-12 w-[52px] object-contain" />
          <span className="hidden flex-col sm:flex">
            <span className="text-sm font-semibold tracking-tight text-zinc-950">Latina&apos;s Design</span>
            <span className="text-xs font-semibold text-brand-gold-dark">Inventario y operaciones</span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <nav aria-label="Navegación principal" className="hidden items-center gap-1.5 lg:flex">
            <Link href="/" aria-current={pathname === "/" ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm font-medium transition ${pathname === "/" ? "bg-brand-primary text-brand-pink-dark font-semibold border border-brand-primary/80 shadow-xs" : "text-zinc-700 hover:bg-brand-pink-light hover:text-brand-pink-dark"}`}>Inicio</Link>
            <Link href="/ventas" aria-current={pathname === "/ventas" ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm font-medium transition ${pathname === "/ventas" ? "bg-brand-primary text-brand-pink-dark font-semibold border border-brand-primary/80 shadow-xs" : "text-zinc-700 hover:bg-brand-pink-light hover:text-brand-pink-dark"}`}>Ventas</Link>
            {[
              { titulo: "Catálogo", items: navItems.filter(item => item.href.startsWith("/catalogo/")) },
              { titulo: "Inventario", items: navItems.filter(item => item.href.startsWith("/inventario/")) },
            ].map(grupo => <details key={grupo.titulo} className="relative">
              <summary className={`cursor-pointer list-none rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${grupo.items.some(item => item.active(pathname)) ? "bg-brand-primary text-brand-pink-dark font-semibold border border-brand-primary/80 shadow-xs" : "text-zinc-700 hover:bg-brand-pink-light hover:text-brand-pink-dark"}`}>{grupo.titulo} <span aria-hidden="true" className="text-brand-gold-dark">▾</span></summary>
              <div className="absolute right-0 top-full z-50 mt-1 w-60 rounded-xl border border-brand-gold/25 bg-white p-1 shadow-lg">{grupo.items.map(item => <Link key={item.href} href={item.href} aria-current={item.active(pathname) ? "page" : undefined} onClick={e => e.currentTarget.closest("details")?.removeAttribute("open")} className={`block rounded-lg px-3 py-2 text-sm ${item.active(pathname) ? "bg-brand-pink-light font-semibold text-brand-pink-dark" : "text-zinc-700 hover:bg-zinc-50"}`}>{item.label}</Link>)}</div>
            </details>)}
            {gestion.map(item => <Link key={item.href} href={item.href} aria-current={item.active(pathname) ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm font-medium transition ${item.active(pathname) ? "bg-brand-primary text-brand-pink-dark font-semibold border border-brand-primary/80 shadow-xs" : "text-zinc-700 hover:bg-brand-pink-light hover:text-brand-pink-dark"}`}>{item.label}</Link>)}
          </nav>
          <div ref={perfilRef} className="relative">
            <button ref={botonPerfil} type="button" onClick={() => { setPerfilAbierto((open) => !open); setIsOpen(false); }} aria-expanded={perfilAbierto} aria-controls="menu-cuenta" aria-label="Abrir menú de cuenta" className="flex items-center gap-2 rounded-full p-1 text-zinc-700 hover:bg-brand-pink-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-primary text-sm font-semibold text-brand-pink-dark">{perfil?.nombre.trim().charAt(0).toLocaleUpperCase() || "U"}</span>
              <span className="hidden max-w-28 truncate text-sm font-medium sm:inline">{perfil?.nombre || "Mi cuenta"}</span>
              <span aria-hidden="true" className="pr-1 text-xs text-brand-gold-dark">▾</span>
            </button>
            {perfilAbierto && <div id="menu-cuenta" aria-label="Cuenta" className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-brand-gold/25 bg-brand-pink-light p-2 shadow-lg">
              <div className="flex items-start gap-3 rounded-lg bg-brand-cream-light p-3">
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-primary text-sm font-semibold text-brand-pink-dark">{perfil?.nombre.trim().charAt(0).toLocaleUpperCase() || "U"}</span>
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-zinc-950">{perfil?.nombre || "Mi cuenta"}</p>
                  {perfil?.correo && <p className="break-all text-xs text-zinc-600">{perfil.correo}</p>}
                </div>
              </div>
              {(perfil?.rol || perfil?.tienda) && <dl className="space-y-2 px-3 py-3 text-sm">
                {perfil.rol && <div><dt className="text-xs text-zinc-500">Rol</dt><dd className="text-zinc-800">{perfil.rol}</dd></div>}
                {perfil.tienda && <div><dt className="text-xs text-zinc-500">Tienda asignada</dt><dd className="text-zinc-800">{perfil.tienda}</dd></div>}
              </dl>}
              {canManageUsers && <Link href="/admin/usuarios"
                aria-current={pathname.startsWith("/admin/usuarios") ? "page" : undefined}
                onClick={() => setPerfilAbierto(false)}
                className="block rounded-lg px-3 py-2.5 text-sm font-medium text-brand-pink-dark hover:bg-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">
                Gestión de usuarios
              </Link>}
              {error && <p role="alert" className="px-3 py-2 text-sm text-red-700">{error}</p>}
              <button type="button" onClick={cerrarSesion} disabled={cerrando} className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium text-brand-gold-dark hover:bg-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:opacity-50">{cerrando ? "Saliendo…" : "Cerrar sesión"}</button>
            </div>}
          </div>

        <button
          type="button"
          onClick={() => { setIsOpen((open) => !open); setPerfilAbierto(false); }}
          aria-controls="mobile-navigation"
          aria-expanded={isOpen}
          aria-label={isOpen ? "Cerrar menú" : "Abrir menú"}
          className="inline-flex items-center justify-center rounded-lg p-2 text-zinc-700 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 lg:hidden"
        >
          {isOpen ? (
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m18 6-12 12M6 6l12 12" />
            </svg>
          ) : (
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          )}
        </button>
        </div>
      </div>

      {isOpen && (
        <nav id="mobile-navigation" aria-label="Navegación móvil" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-zinc-200 bg-white px-4 py-3 lg:hidden">
          {navItems.map((item) => {
            const isActive = item.active(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setIsOpen(false)}
                aria-current={isActive ? "page" : undefined}
                className={`block rounded-lg px-3 py-2.5 text-sm font-medium ${
                  isActive ? "bg-brand-primary font-semibold text-brand-pink-dark border border-brand-primary/80" : "text-zinc-700 hover:bg-brand-pink-light hover:text-brand-pink-dark"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
