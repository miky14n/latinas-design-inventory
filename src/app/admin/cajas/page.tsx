"use client";

import { useEffect, useState, type FormEvent } from "react";

type Importe = { metodo: string; esperado: string };
type Tienda = { id: string; nombre: string; cajas: number; activo: boolean; puede_operar: boolean; fondos: Record<string, string> };
type Caja = {
  id: string; tienda_id: string; tienda: string; numero: number; abierta_por: string | null;
  apertura: string; monto: string; anterior: boolean; puede_operar: boolean; importes: Importe[];
};
type Cierre = {
  id: string; tienda: string; numero: number; cerrada_por: string | null; cierre: string; motivo: string | null;
  sesion: string; puede_reabrir: boolean;
  arqueo: { metodo: string; esperado: number; contado: number }[];
};
type Estado = { tiendas: Tienda[]; abiertas: Caja[]; historial: Cierre[] };

const endpoint = "/api/ventas/caja?vista=administracion";
const moneda = new Intl.NumberFormat("es-BO", { style: "currency", currency: "BOB" });
const fecha = new Intl.DateTimeFormat("es-BO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/La_Paz" });
const medios: Record<string, string> = { EFECTIVO: "Efectivo", QR: "QR", TRANSFERENCIA: "Transferencia", TARJETA: "Tarjeta" };
const formatoImporte = "[0-9]{1,12}([.,][0-9]{1,2})?";
const campo = "mt-1 w-full rounded-xl border border-brand-gold/35 bg-white px-3 py-2 text-sm text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:opacity-60";
const primario = "rounded-xl bg-brand-gold px-4 py-2.5 text-sm font-semibold text-brand-gold-text hover:bg-brand-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2 disabled:opacity-60";
const secundario = "rounded-xl border border-brand-gold/40 bg-white px-4 py-2.5 text-sm font-semibold text-brand-pink-dark hover:bg-brand-pink-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:opacity-60";
const panel = "rounded-2xl border border-brand-gold/30 bg-white p-5 shadow-sm sm:p-6";

async function solicitar<T>(url: string, opciones?: RequestInit): Promise<T> {
  const respuesta = await fetch(url, { cache: "no-store", ...opciones }).catch(() => null);
  if (!respuesta) throw new Error("No se pudo conectar. Actualiza el estado y vuelve a intentarlo.");
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok || !datos) throw new Error(datos?.error || "No se pudo consultar la información de caja.");
  return datos;
}

function FormularioArqueo({ caja, ocupado, cancelar, cerrar }: {
  caja: Caja; ocupado: boolean; cancelar: () => void; cerrar: (body: unknown) => void;
}) {
  const [contados, setContados] = useState<Record<string, string>>(() =>
    Object.fromEntries(caja.importes.map(({ metodo }) => [metodo, "0"])));
  const hayDiferencia = caja.importes.some(({ metodo, esperado }) => {
    const contado = contados[metodo]?.trim().replace(",", ".");
    return contado && Number(contado) !== Number(esperado);
  });

  function confirmar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    cerrar({ sesion: caja.id, lineas: caja.importes.map(i => ({ ...i, contado: contados[i.metodo] ?? "" })), motivo: new FormData(evento.currentTarget).get("motivo") });
  }

  return <form onSubmit={confirmar} aria-label={`Arqueo de caja ${caja.numero} en ${caja.tienda}`} className="mt-4 rounded-xl border border-brand-gold/25 bg-brand-cream-light p-4">
    <fieldset disabled={ocupado} className="space-y-4">
      <legend className="font-semibold text-zinc-950">Arqueo de cierre</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {caja.importes.map(({ metodo, esperado }) => <label key={metodo} className="text-sm font-medium text-zinc-800">
          <span>{medios[metodo] ?? metodo} {metodo === "EFECTIVO" ? "contado" : "verificado"}</span>
          <span className="block text-xs font-normal text-zinc-600">Esperado {moneda.format(Number(esperado))}</span>
          <input className={campo} inputMode="decimal" value={contados[metodo] ?? ""} onChange={evento => setContados(actual => ({ ...actual, [metodo]: evento.target.value }))}
            placeholder="0,00" pattern={formatoImporte} title="Importe no negativo con hasta dos decimales" maxLength={15} required />
        </label>)}
      </div>
      <label className="block text-sm font-medium text-zinc-800">
        Motivo de la diferencia {hayDiferencia ? "(obligatorio)" : "(si corresponde)"}
        <textarea className={campo} name="motivo" rows={2} maxLength={500} required={hayDiferencia} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={primario}>Confirmar cierre</button>
        <button type="button" className={secundario} onClick={cancelar}>Cancelar</button>
      </div>
    </fieldset>
  </form>;
}

export default function CajasPage() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [consulta, setConsulta] = useState({ filtros: "", revision: 0 });
  const [cargando, setCargando] = useState(true);
  const [mutando, setMutando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [sucursal, setSucursal] = useState("");
  const [numeroApertura, setNumeroApertura] = useState(0);
  const [reabriendo, setReabriendo] = useState<string | null>(null);
  const [arqueando, setArqueando] = useState<string | null>(null);

  useEffect(() => {
    const control = new AbortController();
    solicitar<Estado>(`${endpoint}&${consulta.filtros}`, { signal: control.signal })
      .then(datos => { if (!control.signal.aborted) setEstado(datos); })
      .catch(fallo => { if (!control.signal.aborted) { setEstado(null); setError(fallo.message); } })
      .finally(() => { if (!control.signal.aborted) setCargando(false); });
    return () => control.abort();
  }, [consulta]);

  const ocupado = cargando || mutando;
  const tiendasApertura = estado?.tiendas.filter(t => t.activo && t.puede_operar) ?? [];
  const tienda = tiendasApertura.length === 1 ? tiendasApertura[0] : tiendasApertura.find(t => t.id === sucursal);
  const disponibles = tienda ? Array.from({ length: tienda.cajas }, (_, i) => i + 1)
    .filter(numero => !estado?.abiertas.some(caja => caja.tienda_id === tienda.id && caja.numero === numero)) : [];
  const cajaApertura = disponibles.length === 1 ? disponibles[0] : disponibles.includes(numeroApertura) ? numeroApertura : 0;
  const efectivoAnterior = tienda?.fondos[cajaApertura];

  function actualizar(filtros = consulta.filtros) {
    setError("");
    setCargando(true);
    setConsulta(actual => ({ filtros, revision: actual.revision + 1 }));
  }

  async function guardar(metodo: "POST" | "PATCH", datos: unknown, mensaje: string, accion?: "reabrir") {
    if (ocupado) return false;
    setMutando(true);
    setError("");
    setAviso("");
    try {
      await solicitar(accion ? `${endpoint}&accion=${accion}` : endpoint, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) });
      setAviso(mensaje);
      actualizar();
      return true;
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo guardar la operación de caja.");
      return false;
    } finally {
      setMutando(false);
    }
  }

  async function abrir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!tienda) return;
    const formulario = evento.currentTarget;
    const datos = new FormData(formulario);
    if (await guardar("POST", { tienda: tienda.id, caja: Number(datos.get("caja")), monto: datos.get("monto") }, "Caja abierta correctamente.")) formulario.reset();
  }

  async function reabrir(evento: FormEvent<HTMLFormElement>, cierre: Cierre) {
    evento.preventDefault();
    const motivo = new FormData(evento.currentTarget).get("motivo");
    if (await guardar("PATCH", { sesion: cierre.sesion, cierre: cierre.cierre, motivo }, "Caja reabierta. El arqueo anterior permanece en el historial.", "reabrir")) {
      setReabriendo(null);
    }
  }

  function filtrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    const desde = String(datos.get("desde") ?? "");
    const hasta = String(datos.get("hasta") ?? "");
    if (desde && hasta && desde > hasta) {
      setError("La fecha inicial debe ser anterior o igual a la final.");
      return;
    }
    const parametros = new URLSearchParams();
    for (const [clave, valor] of datos) if (valor) parametros.set(clave, String(valor));
    actualizar(parametros.toString());
  }

  return <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 sm:py-12">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl">Cajas</h1>
      <button type="button" className={secundario} onClick={() => actualizar()} disabled={ocupado}>Actualizar estado</button>
    </header>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {aviso && <p role="status" className="rounded-xl bg-brand-pink-light p-3 text-sm font-medium text-brand-pink-dark">{aviso}</p>}
    {ocupado && <p role="status" className="text-sm text-zinc-600">{mutando ? "Guardando operación…" : "Actualizando cajas…"}</p>}

    {estado && <>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.55fr)]">
        <section className={panel} aria-labelledby="abiertas-heading">
          <h2 id="abiertas-heading" className="text-xl font-semibold text-zinc-950">Cajas abiertas</h2>
          {!estado.abiertas.length && <p className="mt-3 text-sm text-zinc-600">En este momento no hay cajas abiertas.</p>}
          <div className="mt-4 space-y-3">
            {estado.abiertas.map(caja => <article key={caja.id} className="rounded-xl border border-brand-gold/25 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-zinc-950">{caja.tienda} · Caja {caja.numero}</h3>
                  <p className="mt-1 text-sm text-zinc-600">{fecha.format(new Date(caja.apertura))}{caja.abierta_por ? ` · ${caja.abierta_por}` : ""}</p>
                </div>
                {arqueando !== caja.id && caja.puede_operar && <button type="button" className={secundario} onClick={() => setArqueando(caja.id)} disabled={ocupado}>Hacer arqueo</button>}
              </div>
              <p className="mt-2 text-sm text-zinc-800">Efectivo inicial <strong>{moneda.format(Number(caja.monto))}</strong></p>
              {caja.anterior && <p className="mt-2 text-sm font-medium text-brand-gold-text">Abierta desde un día anterior</p>}
              {arqueando === caja.id && caja.puede_operar && <FormularioArqueo key={`${caja.id}:${JSON.stringify(caja.importes)}`} caja={caja} ocupado={ocupado}
                cancelar={() => setArqueando(null)} cerrar={async datos => { if (await guardar("PATCH", datos, "Arqueo registrado y caja cerrada.")) setArqueando(null); }} />}
            </article>)}
          </div>
        </section>

        <section className={panel} aria-labelledby="apertura-heading">
          <h2 id="apertura-heading" className="text-xl font-semibold text-zinc-950">Abrir caja</h2>
          {tiendasApertura.length ? <form onSubmit={abrir} className="mt-4 space-y-4">
            <label className="block text-sm font-medium text-zinc-800">Sucursal
              <select className={campo} value={tienda?.id ?? ""} onChange={evento => { setSucursal(evento.target.value); setNumeroApertura(0); }} disabled={ocupado} required>
                <option value="">Selecciona una sucursal</option>
                {tiendasApertura.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </label>
            {tienda && (disponibles.length ? <label className="block text-sm font-medium text-zinc-800">Caja
              <select className={campo} name="caja" value={cajaApertura || ""} onChange={evento => setNumeroApertura(Number(evento.target.value))} disabled={ocupado} required>
                <option value="">Selecciona una caja</option>
                {disponibles.map(n => <option key={n} value={n}>Caja {n}</option>)}
              </select>
            </label> : <p className="text-sm text-zinc-600">Todas las cajas de esta sucursal están abiertas.</p>)}
            {cajaApertura > 0 && <label className="block text-sm font-medium text-zinc-800">Efectivo inicial (Bs)
              <input key={`${tienda?.id}:${cajaApertura}:${efectivoAnterior}`} className={campo} name="monto" inputMode="decimal" pattern={formatoImporte} title="Importe no negativo con hasta dos decimales" maxLength={15} defaultValue={efectivoAnterior ?? "0"} disabled={ocupado} required />
              <span className="mt-1 block font-normal text-zinc-600">{efectivoAnterior === undefined
                ? "Esta caja aún no tiene un arqueo previo. Confirma el efectivo inicial."
                : "Se cargó el efectivo contado en el último arqueo. Puedes ajustar el importe."}</span>
            </label>}
            <button className={primario} disabled={ocupado || cajaApertura === 0}>Abrir caja</button>
          </form> : <p className="mt-3 text-sm text-zinc-600">Tu cuenta no tiene sucursales habilitadas para abrir caja.</p>}
        </section>
      </div>

      <section className={panel} aria-labelledby="historial-heading">
        <h2 id="historial-heading" className="text-xl font-semibold text-zinc-950">Historial de cierres</h2>
        <form onSubmit={filtrar} className="mt-4 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <label className="text-sm font-medium text-zinc-800">Sucursal<select name="tienda" className={campo}><option value="">Todas</option>{estado.tiendas.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
          <label className="text-sm font-medium text-zinc-800">Número de caja<input name="caja" type="number" min="1" max="32767" className={campo} /></label>
          <label className="text-sm font-medium text-zinc-800">Desde<input name="desde" type="date" className={campo} /></label>
          <label className="text-sm font-medium text-zinc-800">Hasta<input name="hasta" type="date" className={campo} /></label>
          <button className={secundario} disabled={ocupado}>Filtrar cierres</button>
        </form>
        {!estado.historial.length && <p className="mt-4 text-sm text-zinc-600">No hay cierres para estos filtros.</p>}
        {estado.historial.length === 50 && <p className="mt-4 text-sm text-zinc-600">Se muestran los 50 cierres más recientes. Ajusta los filtros para consultar otros.</p>}
        <div className="mt-4 space-y-2">
          {estado.historial.map(cierre => <details key={cierre.id} className="rounded-xl border border-brand-gold/25 bg-brand-cream-light px-4 py-3">
            <summary className="cursor-pointer rounded-sm text-sm font-semibold text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">
              {cierre.tienda} · Caja {cierre.numero} · {fecha.format(new Date(cierre.cierre))}
              {cierre.arqueo.some(i => i.contado !== i.esperado) && <span className="ml-2 font-medium text-brand-pink-dark">Con diferencia</span>}
            </summary>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {cierre.arqueo.map(i => <div key={i.metodo}><dt className="font-medium">{medios[i.metodo] ?? i.metodo}</dt><dd className="text-zinc-700">Esperado {moneda.format(i.esperado)} · Verificado {moneda.format(i.contado)}</dd></div>)}
            </dl>
            {cierre.cerrada_por && <p className="mt-3 text-sm text-zinc-700">Cerrada por {cierre.cerrada_por}</p>}
            {cierre.motivo && <p className="mt-2 break-words text-sm text-zinc-700">Motivo de la diferencia: {cierre.motivo}</p>}
            {cierre.puede_reabrir && (reabriendo === cierre.id ? (
              <form className="mt-4 space-y-3" onSubmit={evento => void reabrir(evento, cierre)}>
                <label className="block text-sm font-medium">Motivo de la reapertura
                  <textarea name="motivo" className={campo} rows={2} maxLength={500} required disabled={ocupado} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button className={primario} disabled={ocupado}>Confirmar reapertura</button>
                  <button type="button" className={secundario} disabled={ocupado} onClick={() => setReabriendo(null)}>Cancelar</button>
                </div>
              </form>
            ) : <button type="button" className={`${secundario} mt-3`} disabled={ocupado} onClick={() => setReabriendo(cierre.id)}>Reabrir caja</button>)}
          </details>)}
        </div>
      </section>
    </>}
  </main>;
}
