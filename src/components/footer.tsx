import Link from "next/link";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-brand-gold/30 bg-brand-cream/80">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-zinc-600 sm:flex-row sm:px-6 lg:px-8">
        <p className="font-medium text-zinc-700">
          Latina&apos;s Design · <span className="font-semibold text-brand-gold-dark">Inventario y operaciones</span>
        </p>
        <div className="flex items-center gap-5">
          <Link href="/" prefetch={false} className="font-medium text-zinc-600 transition-colors hover:text-brand-pink-dark focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-gold">
            Inicio
          </Link>
        </div>
      </div>
    </footer>
  );
}
