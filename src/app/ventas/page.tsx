"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CamaraEscaneo } from "@/components/escaneo/camara";
import { EscanerOP2 } from "@/components/escaneo/op2";

type SesionCaja = { id: string; numero: number; apertura: string; monto: string; anterior: boolean };
type TiendaCaja = { id: string; nombre: string; tipo: string; cajas: number; sesiones: SesionCaja[]; fondos: Record<string, string> };
type EstadoCaja = { tiendas: TiendaCaja[] };
type ConfiguracionProducto = { precio: string | null; costo_vigente: boolean };
type Producto = ConfiguracionProducto & {
  id: string; producto_id: string; nombre: string; codigo_interno: string; talla: string; color: string;
  disponible: number; puede_precio: boolean; puede_costo: boolean;
};
type Linea = Producto & { unidades: number };
type Cliente = { id: string; nombre: string; telefono: string | null };
const clienteNuevo = { nombre: "", apellido: "", telefono: "", email: "" };
type Cobro = {
  clave: string; caja: string; cliente: string | null; metodo: "EFECTIVO" | "QR"; referencia: string | null;
  importe: string; lineas: { variante_id: string; cantidad: number }[];
};
type VentaHistorial = { numero: string; fecha: string; estado: string; total: string; pagado: string; medios: string };

class VentaError extends Error {
  constructor(mensaje: string, readonly estado?: number) { super(mensaje); }
}

const fechaApertura = new Intl.DateTimeFormat("es-BO", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/La_Paz",
});
const bolivianos = new Intl.NumberFormat("es-BO", { style: "currency", currency: "BOB" });
const campo = "w-full rounded-xl border border-brand-gold/40 bg-white px-3 py-2.5 text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:opacity-60";
const boton = "rounded-xl border border-brand-gold/40 bg-white px-3 py-2 text-sm font-semibold text-brand-pink-dark hover:bg-brand-pink-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:opacity-50";

async function solicitarEstado(apertura?: { tienda: string; caja: number; monto: string }, signal?: AbortSignal): Promise<EstadoCaja> {
  const respuesta = await fetch("/api/ventas/caja", apertura ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(apertura),
  } : { cache: "no-store", signal }).catch(() => null);
  if (!respuesta) throw new Error("No se pudo conectar. Actualiza el estado antes de volver a intentarlo.");
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok || !datos) throw new Error(datos?.error || "No se pudo consultar el estado de caja. Inténtalo nuevamente.");
  return datos;
}

async function buscarProductos(caja: string, buscar: string, exacto = false): Promise<Producto[]> {
  const respuesta = await solicitarVenta<{ productos: Producto[] }>({ caja, buscar, exacto });
  return respuesta.productos;
}

async function solicitarVenta<T>(opciones: { caja: string; buscar?: string; exacto?: boolean; buscarCliente?: boolean; altaCliente?: boolean; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const parametros = new URLSearchParams({ caja: opciones.caja, buscar: opciones.buscar ?? "", codigo: opciones.exacto ? "1" : "0" });
  if (opciones.buscarCliente) parametros.set("buscar_cliente", "1");
  if (opciones.altaCliente) parametros.set("accion", "registrar_cliente");
  const respuesta = await fetch(`/api/ventas/productos?${parametros}`, opciones.body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opciones.body),
  } : { cache: "no-store", signal: opciones.signal }).catch(() => null);
  const datos = await respuesta?.json().catch(() => null);
  if (!respuesta?.ok || !datos) throw new VentaError(datos?.error || (opciones.altaCliente
    ? "No se pudo confirmar el registro. Busca al cliente por teléfono o correo antes de reintentar."
    : opciones.body
    ? "No se pudo confirmar el resultado del cobro. Reintenta la misma operación."
    : "No se pudo completar la consulta. Inténtalo nuevamente."), respuesta?.status);
  return datos;
}

function CarritoMinorista({ caja, alCobrar }: { caja: string; alCobrar: () => void }) {
  const [resultados, setResultados] = useState<Producto[] | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const carrito = useRef<Linea[]>([]);
  const [herramienta, setHerramienta] = useState<"camara" | "celular" | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState("");
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [busquedaCliente, setBusquedaCliente] = useState("");
  const [buscandoClientes, setBuscandoClientes] = useState(false);
  const [errorCliente, setErrorCliente] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [altaCliente, setAltaCliente] = useState<typeof clienteNuevo | null>(null);
  const [guardandoCliente, setGuardandoCliente] = useState(false);
  const [metodo, setMetodo] = useState<"EFECTIVO" | "QR">("EFECTIVO");
  const [referencia, setReferencia] = useState("");
  const [vendiendo, setVendiendo] = useState(false);
  const clavePendiente = `ventas:cobro-pendiente:${caja}`;
  const [pendiente, setPendiente] = useState<Cobro | null>(() => {
    try {
      return JSON.parse(window.sessionStorage.getItem(clavePendiente) ?? "null") as Cobro | null;
    } catch {
      return null;
    }
  });
  const operando = useRef(false);
  const [errorCobro, setErrorCobro] = useState("");
  const [mensajeVenta, setMensajeVenta] = useState("");

  function actualizar(nuevas: Linea[]) {
    carrito.current = nuevas;
    setLineas(nuevas);
  }

  function guardarPendiente(cobro: Cobro | null) {
    setPendiente(cobro);
    try {
      if (cobro) window.sessionStorage.setItem(clavePendiente, JSON.stringify(cobro));
      else window.sessionStorage.removeItem(clavePendiente);
    } catch {
      // El reintento sigue disponible mientras esta vista permanezca abierta.
    }
  }

  function agregar(producto: Producto) {
    if (operando.current || pendiente) return false;
    const actual = carrito.current.find(linea => linea.id === producto.id);
    const unidades = (actual?.unidades ?? 0) + 1;
    if (unidades > producto.disponible) {
      setError(`Solo hay ${producto.disponible} unidades disponibles de esta variante.`);
      return false;
    }
    const nueva = { ...producto, unidades };
    actualizar(actual ? carrito.current.map(linea => linea.id === producto.id ? nueva : linea) : [...carrito.current, nueva]);
    setError("");
    return true;
  }

  async function buscar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const termino = String(new FormData(evento.currentTarget).get("consulta") ?? "").trim();
    if (!termino || buscando) return;
    setBuscando(true);
    setResultados(null);
    setError("");
    try {
      const productos = await buscarProductos(caja, termino);
      setResultados(productos);
      if (!operando.current && !pendiente) {
        const configuraciones = new Map(productos.map(producto => [producto.producto_id, producto]));
        actualizar(carrito.current.map(linea => {
          const datos = configuraciones.get(linea.producto_id);
          return datos ? { ...linea, precio: datos.precio, costo_vigente: datos.costo_vigente } : linea;
        }));
      }
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo buscar el producto.");
    } finally {
      setBuscando(false);
    }
  }

  async function leer(codigo: string) {
    try {
      const productos = await buscarProductos(caja, codigo, true);
      if (productos.length === 1) return agregar(productos[0]);
      setError(productos.length ? "El código coincide con más de una variante. Selecciónala en el buscador." : "No hay una variante disponible con ese código en esta sucursal.");
      if (productos.length) setResultados(productos);
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo consultar el código escaneado.");
    }
    return false;
  }

  const faltaConfiguracion = lineas.some(linea => !linea.costo_vigente || linea.precio === null);
  const faltaPrecio = lineas.some(linea => linea.precio === null);
  const centavos = lineas.reduce((total, linea) =>
    total + BigInt((linea.precio ?? "0").replace(".", "")) * BigInt(linea.unidades), BigInt(0));

  async function buscarCliente() {
    if (buscandoClientes || !busquedaCliente.trim()) return;
    setBuscandoClientes(true);
    setClientes(null);
    setClienteId("");
    setErrorCliente("");
    try {
      const datos = await solicitarVenta<{ clientes: Cliente[] }>({ caja, buscar: busquedaCliente.trim(), buscarCliente: true });
      setClientes(datos.clientes);
    } catch (fallo) {
      setErrorCliente(fallo instanceof Error ? fallo.message : "No se pudo buscar al cliente.");
    } finally {
      setBuscandoClientes(false);
    }
  }

  async function guardarCliente() {
    if (!altaCliente || guardandoCliente) return;
    setGuardandoCliente(true);
    setErrorCliente("");
    try {
      const { cliente } = await solicitarVenta<{ cliente: Cliente }>({
        caja, altaCliente: true, body: { caja, ...altaCliente },
      });
      setClientes(actuales => [cliente, ...(actuales ?? []).filter(item => item.id !== cliente.id)]);
      setClienteId(cliente.id);
      setBusquedaCliente("");
      setAltaCliente(null);
    } catch (fallo) {
      setErrorCliente(fallo instanceof Error ? fallo.message : "No se pudo registrar al cliente.");
    } finally {
      setGuardandoCliente(false);
    }
  }

  async function cobrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (operando.current || altaCliente || buscandoClientes || (!pendiente && !carrito.current.length)) return;
    if (!pendiente && faltaConfiguracion) {
      setErrorCobro("Completa los precios y costos pendientes antes de cobrar.");
      return;
    }
    if (!pendiente && centavos <= BigInt(0)) {
      setErrorCobro("El total de la venta debe ser mayor a cero.");
      return;
    }
    const cobro = pendiente ?? {
      clave: crypto.randomUUID(), caja, cliente: clienteId || null,
      lineas: carrito.current.map(linea => ({ variante_id: linea.id, cantidad: linea.unidades })),
      metodo, referencia: metodo === "QR" ? referencia : null,
      importe: `${centavos / BigInt(100)}.${String(centavos % BigInt(100)).padStart(2, "0")}`,
    };
    operando.current = true;
    setVendiendo(true);
    guardarPendiente(cobro);
    setErrorCobro("");
    setMensajeVenta("");
    try {
      const datos = await solicitarVenta<{ id: string; numero: string }>({ caja, body: cobro });
      actualizar([]);
      guardarPendiente(null);
      setResultados(null);
      setClientes(null);
      setBusquedaCliente("");
      setClienteId("");
      setReferencia("");
      setMetodo("EFECTIVO");
      setMensajeVenta(`Venta ${datos.numero} cobrada y entregada.`);
      alCobrar();
    } catch (fallo) {
      if (fallo instanceof VentaError && (fallo.estado === 400 || fallo.estado === 409 || (!pendiente && (fallo.estado === 401 || fallo.estado === 403)))) guardarPendiente(null);
      setErrorCobro(fallo instanceof Error ? fallo.message : "No se pudo confirmar el resultado del cobro.");
    } finally {
      operando.current = false;
      setVendiendo(false);
    }
  }

  return <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
    <section aria-labelledby="buscar-heading" className="min-w-0 space-y-4 rounded-2xl border border-brand-gold/30 bg-white p-5 shadow-sm">
      <h2 id="buscar-heading" className="text-xl font-semibold text-zinc-950">Agregar productos</h2>
      <form onSubmit={buscar} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-48 space-y-1 text-sm font-medium text-zinc-800">
          <span>Buscar por nombre o código</span>
          <input name="consulta" type="search" autoComplete="off" className={campo} maxLength={200} required />
        </label>
        <button className={boton} disabled={buscando}>{buscando ? "Buscando…" : "Buscar"}</button>
      </form>
      {!herramienta && <div className="flex flex-wrap gap-2">
        <button type="button" className={boton} onClick={() => setHerramienta("camara")}>Escanear con cámara</button>
        <button type="button" className={boton} onClick={() => setHerramienta("celular")}>Vincular celular</button>
      </div>}
      {herramienta === "camara" && <CamaraEscaneo multiples onScan={leer} onClose={() => setHerramienta(null)} />}
      {herramienta === "celular" && <EscanerOP2 multiples onScan={leer} onClose={() => setHerramienta(null)} />}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-800">{error}</p>}
      {resultados && (resultados.length ? <ul className="divide-y divide-brand-gold/20">
        {resultados.map(producto => <li key={producto.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <div className="min-w-0">
            <p className="break-words font-semibold text-zinc-950">{producto.nombre}</p>
            <p className="text-zinc-600">{producto.talla} · {producto.color} · {producto.disponible} disponibles</p>
            <p className="text-zinc-700">{producto.precio === null ? "Sin precio minorista vigente" : bolivianos.format(Number(producto.precio))}</p>
            {producto.precio === null && <AvisoPrecioPendiente producto={producto} />}
            {!producto.costo_vigente && <p className="text-sm text-brand-gold-text">Sin costo vigente</p>}
          </div>
          <button type="button" className={boton} disabled={Boolean(pendiente)} aria-label={`Agregar ${producto.nombre}, ${producto.talla}, ${producto.color}`} onClick={() => agregar(producto)}>Agregar</button>
        </li>)}
      </ul> : <p role="status" className="text-sm text-zinc-600">No hay variantes disponibles para esta búsqueda.</p>)}
    </section>
    <form onSubmit={cobrar} aria-labelledby="carrito-heading" className="min-w-0 rounded-2xl border border-brand-gold/30 bg-white p-5 shadow-sm">
      <h2 id="carrito-heading" className="text-xl font-semibold text-zinc-950">Carrito</h2>
      {mensajeVenta && <p role="status" className="mt-3 rounded-lg bg-brand-pink-light p-3 text-sm font-medium text-brand-pink-dark">{mensajeVenta}</p>}
      {pendiente && <p role="status" className="mt-3 text-sm text-zinc-700">Hay un cobro pendiente de confirmación por {bolivianos.format(Number(pendiente.importe))}. Confírmalo antes de cambiar el carrito.</p>}
      {!lineas.length && !pendiente && <p className="mt-3 text-sm text-zinc-600">Busca o escanea una prenda para agregarla.</p>}
      {lineas.length > 0 && <>
        <ul className="mt-2 divide-y divide-brand-gold/20">
          {lineas.map((linea, indice) => <li key={linea.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold text-zinc-950">{linea.nombre}</p>
              <p className="text-sm text-zinc-600">{linea.talla} · {linea.color} · {linea.precio === null ? "Sin precio minorista vigente" : `${bolivianos.format(Number(linea.precio))} por unidad`}</p>
              {linea.precio === null && <AvisoPrecioPendiente producto={linea} />}
              {!linea.costo_vigente && <p className="text-sm text-brand-gold-text">Sin costo vigente</p>}
            </div>
            {!pendiente && lineas.findIndex(item => item.producto_id === linea.producto_id) === indice && (
              <CompletarDatosVenta caja={caja} producto={linea} alGuardar={datos => {
                const aplicar = <T extends Producto>(item: T): T => item.producto_id === linea.producto_id ? { ...item, ...datos } : item;
                actualizar(carrito.current.map(aplicar));
                setResultados(actuales => actuales?.map(aplicar) ?? null);
                setErrorCobro("");
              }} />
            )}
            <div className="flex items-center gap-2">
              <button type="button" className={boton} disabled={Boolean(pendiente)} aria-label={`${linea.unidades === 1 ? "Quitar" : "Restar una unidad de"} ${linea.nombre}, ${linea.talla}, ${linea.color}`}
                onClick={() => actualizar(carrito.current.flatMap(item => item.id !== linea.id ? [item] : item.unidades > 1 ? [{ ...item, unidades: item.unidades - 1 }] : []))}>−</button>
              <span aria-label="Unidades" className="min-w-5 text-center text-sm font-semibold tabular-nums">{linea.unidades}</span>
              <button type="button" className={boton} disabled={Boolean(pendiente) || linea.unidades >= linea.disponible} aria-label={`Sumar una unidad de ${linea.nombre}, ${linea.talla}, ${linea.color}`} onClick={() => agregar(linea)}>+</button>
            </div>
          </li>)}
        </ul>
        <p role="status" className="mt-3 flex flex-wrap justify-between gap-2 rounded-xl bg-brand-pink-light p-3 text-sm text-zinc-950">
          <span>Subtotal</span><strong className="tabular-nums">{faltaPrecio ? "Pendiente de precio" : bolivianos.format(Number(centavos) / 100)}</strong>
        </p>
      </>}
      {lineas.length > 0 && <>
        <fieldset className="mt-4 space-y-2 text-sm" disabled={Boolean(pendiente) || buscandoClientes || guardandoCliente}>
          <legend className="font-medium text-zinc-800">Cliente</legend>
          {altaCliente ? (
            <div className="space-y-3 rounded-xl border border-brand-gold/30 p-3"
              onKeyDown={evento => { if (evento.key === "Enter" && evento.target instanceof HTMLInputElement) evento.preventDefault(); }}>
              <p className="font-semibold">Registrar cliente</p>
              <p className="text-zinc-700">Ingresa el nombre y al menos un teléfono o correo.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block">Nombre
                  <input className={campo} autoComplete="given-name" maxLength={100} value={altaCliente.nombre}
                    onChange={evento => setAltaCliente({ ...altaCliente, nombre: evento.target.value })} />
                </label>
                <label className="block">Apellido
                  <input className={campo} autoComplete="family-name" maxLength={100} value={altaCliente.apellido}
                    onChange={evento => setAltaCliente({ ...altaCliente, apellido: evento.target.value })} />
                </label>
                <label className="block">Teléfono
                  <input className={campo} type="tel" autoComplete="tel" maxLength={30} value={altaCliente.telefono}
                    onChange={evento => setAltaCliente({ ...altaCliente, telefono: evento.target.value })} />
                </label>
                <label className="block">Correo electrónico
                  <input className={campo} type="email" autoComplete="email" maxLength={254} value={altaCliente.email}
                    onChange={evento => setAltaCliente({ ...altaCliente, email: evento.target.value })} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={boton} onClick={() => void guardarCliente()}
                  disabled={!altaCliente.nombre.trim() || !(altaCliente.telefono.trim() || altaCliente.email.trim())}>
                  {guardandoCliente ? "Guardando cliente…" : "Guardar y seleccionar"}
                </button>
                <button type="button" className={boton} onClick={() => { setAltaCliente(null); setErrorCliente(""); }}>Cancelar</button>
              </div>
            </div>
          ) : <>
          <div className="flex flex-wrap gap-2">
            <input className={`${campo} flex-1 basis-40`} value={busquedaCliente}
              onChange={evento => { setBusquedaCliente(evento.target.value); setClientes(null); setClienteId(""); setErrorCliente(""); }}
              onKeyDown={evento => { if (evento.key === "Enter") { evento.preventDefault(); void buscarCliente(); } }}
              placeholder="Nombre, teléfono o correo" aria-label="Buscar cliente" maxLength={120} />
            <button type="button" className={boton} disabled={!busquedaCliente.trim()} onClick={() => void buscarCliente()}>Buscar cliente</button>
          </div>
          {buscandoClientes && <p role="status">Buscando clientes…</p>}
          {clientes?.length === 0 && <p role="status">No se encontraron clientes.</p>}
          <select aria-label="Cliente de la venta" className={campo} value={clienteId} onChange={evento => setClienteId(evento.target.value)}>
            <option value="">Venta anónima</option>
            {clientes?.map(cliente => <option key={cliente.id} value={cliente.id}>{cliente.nombre}{cliente.telefono ? ` · ${cliente.telefono}` : ""}</option>)}
          </select>
          <button type="button" className={boton} onClick={() => { setAltaCliente(clienteNuevo); setErrorCliente(""); }}>Registrar cliente</button>
          </>}
          {errorCliente && <p role="alert" className="text-red-800">{errorCliente}</p>}
        </fieldset>
        <fieldset className="mt-4 space-y-2" disabled={Boolean(pendiente)}>
          <legend className="text-sm font-medium text-zinc-800">Medio de pago</legend>
          {(["EFECTIVO", "QR"] as const).map(opcion => <label key={opcion} className="flex items-center gap-2 text-sm text-zinc-800">
            <input type="radio" name="medio-pago" value={opcion} checked={metodo === opcion} onChange={() => setMetodo(opcion)} className="accent-[#c6a15b]" />
            {opcion === "QR" ? "QR verificado" : "Efectivo"}
          </label>)}
        </fieldset>
        {metodo === "QR" && <label className="mt-3 block text-sm font-medium text-zinc-800">Referencia del pago QR
          <input className={campo} value={referencia} onChange={evento => setReferencia(evento.target.value)} maxLength={120} required disabled={Boolean(pendiente)} />
        </label>}
      </>}
      {errorCobro && <p role="alert" className="mt-3 text-sm text-red-800">{errorCobro}</p>}
      {faltaConfiguracion && !pendiente && (
        <p className="mt-3 text-sm text-brand-gold-text">Completa los datos marcados para cobrar. Si no tienes permiso para registrarlos, pide a administración que los complete y vuelve a buscar el producto.</p>
      )}
      {(lineas.length > 0 || pendiente) && (
        <button className="mt-4 w-full rounded-xl bg-brand-gold px-4 py-2.5 font-semibold text-brand-gold-text hover:bg-brand-gold-light disabled:opacity-60" disabled={vendiendo || buscandoClientes || Boolean(altaCliente) || (!pendiente && faltaConfiguracion)}>
          {vendiendo ? "Registrando pago…" : pendiente ? "Reintentar el cobro" : "Cobrar y entregar"}
        </button>
      )}
    </form>
  </div>;
}

function AvisoPrecioPendiente({ producto }: { producto: Pick<Producto, "nombre" | "codigo_interno"> }) {
  return <p className="mt-1 break-words text-sm text-brand-gold-text">
    Comunícate con Administración e indica que falta el precio minorista de{" "}
    <strong>{producto.nombre} ({producto.codigo_interno})</strong>.
  </p>;
}

function CompletarDatosVenta({ caja, producto, alGuardar }: {
  caja: string; producto: Producto; alGuardar: (datos: ConfiguracionProducto) => void;
}) {
  const [precio, setPrecio] = useState("");
  const [costo, setCosto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const pidePrecio = producto.precio === null && producto.puede_precio;
  const pideCosto = !producto.costo_vigente && producto.puede_costo;
  if (!pidePrecio && !pideCosto) return null;

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      const respuesta = await fetch("/api/ventas/productos", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caja, producto: producto.producto_id, precio: pidePrecio ? precio : null, costo: pideCosto ? costo : null }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok || !datos) throw new Error(datos?.error || "No se pudieron guardar los datos.");
      alGuardar(datos);
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudieron guardar los datos.");
    } finally {
      setGuardando(false);
    }
  }

  return <fieldset disabled={guardando} className="w-full space-y-2 rounded-xl border border-brand-gold/30 p-3 text-sm"
    onKeyDown={evento => { if (evento.key === "Enter" && evento.target instanceof HTMLInputElement) evento.preventDefault(); }}>
    <legend className="px-1 font-medium">Datos pendientes de {producto.nombre}</legend>
    {pidePrecio && <label className="block">Precio minorista (Bs)
      <input className={campo} inputMode="decimal" maxLength={15} value={precio} onChange={evento => setPrecio(evento.target.value)} />
    </label>}
    {pideCosto && <label className="block">Costo unitario (Bs)
      <input className={campo} inputMode="decimal" maxLength={15} value={costo} onChange={evento => setCosto(evento.target.value)} />
    </label>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <button type="button" className={boton} disabled={(pidePrecio && !precio.trim()) || (pideCosto && !costo.trim())}
      onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar datos del producto"}</button>
  </fieldset>;
}

function HistorialVentas({ tienda, revision }: { tienda: string; revision: number }) {
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState<{ revision: number; ventas: VentaHistorial[]; error?: string } | null>(null);

  useEffect(() => {
    if (!abierto) return;
    const control = new AbortController();
    async function cargar() {
      try {
        const respuesta = await fetch(`/api/ventas/productos?${new URLSearchParams({ historial: tienda })}`, {
          cache: "no-store", signal: control.signal,
        });
        const datos = await respuesta.json();
        if (!respuesta.ok) throw new Error(datos.error);
        if (!control.signal.aborted) setEstado({ revision, ventas: datos.ventas });
      } catch (fallo) {
        if (!control.signal.aborted) setEstado({ revision, ventas: [], error: fallo instanceof Error ? fallo.message : "Error de consulta." });
      }
    }
    void cargar();
    return () => control.abort();
  }, [abierto, revision, tienda]);

  return <details className="mt-6 rounded-2xl border border-brand-gold/30 bg-white p-5" onToggle={evento => setAbierto(evento.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold text-zinc-950">Historial de ventas de la sucursal</summary>
    {abierto && (estado?.revision !== revision ? <p className="mt-3 text-sm" role="status">Consultando ventas…</p> :
      estado.error ? <p role="alert" className="mt-3 text-sm text-red-800">No se pudo cargar el historial. Vuelve a abrir esta sección para reintentar.</p> :
      !estado.ventas.length ? <p className="mt-3 text-sm">Aún no hay ventas de mostrador en esta sucursal.</p> :
      <ul className="mt-3 divide-y divide-brand-gold/20" aria-label="Hasta 50 ventas recientes">
        {estado.ventas.map(venta => <li key={venta.numero} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <div><p className="font-semibold">{venta.numero}</p><p>{fechaApertura.format(new Date(venta.fecha))}</p></div>
          <div><p>{bolivianos.format(Number(venta.total))} · {venta.medios || "Sin cobro vigente"}</p>
            <p>{venta.estado === "ANULADA" ? "Anulada" : `Registrado en caja: ${bolivianos.format(Number(venta.pagado))}`}</p></div>
        </li>)}
      </ul>)}
  </details>;
}

export default function Ventas() {
  const [estado, setEstado] = useState<EstadoCaja | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [revisionHistorial, setRevisionHistorial] = useState(0);
  const [tiendaId, setTiendaId] = useState("");
  const [numero, setNumero] = useState("");
  const [abriendo, setAbriendo] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controlador = new AbortController();
    solicitarEstado(undefined, controlador.signal).then(setEstado).catch((fallo: unknown) => {
      if (!controlador.signal.aborted) setError(fallo instanceof Error ? fallo.message : "No se pudo consultar el estado de caja.");
    });
    return () => controlador.abort();
  }, [recarga]);

  const tiendas = estado?.tiendas ?? [];
  const tienda = tiendas.length === 1 ? tiendas[0] : tiendas.find(t => t.id === tiendaId);
  const caja = tienda?.cajas === 1 ? 1 : Number(numero) <= (tienda?.cajas ?? 0) ? Number(numero) : 0;
  const sesion = tienda?.sesiones.find(s => s.numero === caja);

  function actualizarEstado() {
    setError("");
    setEstado(null);
    setRecarga(valor => valor + 1);
  }

  async function abrir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!tienda || !caja || sesion || abriendo) return;
    const monto = String(new FormData(evento.currentTarget).get("monto") ?? "").trim();
    setError("");
    setAbriendo(true);
    try {
      setEstado(await solicitarEstado({ tienda: tienda.id, caja, monto }));
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo abrir la caja. Actualiza el estado antes de reintentar.");
    } finally {
      setAbriendo(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl">Ventas</h1>
      </header>
      <section aria-labelledby="caja-heading" className="max-w-2xl overflow-hidden rounded-2xl border border-brand-gold/30 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-gold/20 bg-brand-pink-light px-5 py-4 sm:px-7">
          <h2 id="caja-heading" className="text-lg font-semibold text-zinc-950">Caja de la sucursal</h2>
          {tienda && caja > 0 && (
            <p role="status" className={`rounded-full px-3 py-1 text-sm font-medium ${sesion ? "bg-brand-primary text-brand-pink-dark" : "bg-brand-cream text-zinc-700"}`}>
              {sesion ? "Caja abierta" : "Caja cerrada"}
            </p>
          )}
        </div>
        <div className="space-y-5 p-5 sm:p-7">
          {!estado && !error && <p role="status" className="text-sm text-zinc-600">Consultando el estado de caja…</p>}
          {estado && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                {tiendas.length === 1 ? <><p className="text-sm text-zinc-600">Sucursal</p><p className="mt-1 font-medium text-zinc-950">{tienda?.nombre}</p></> : (
                  <label className="block space-y-1.5 text-sm font-medium text-zinc-700">
                    <span>Sucursal</span>
                    <select className={campo} value={tiendaId} disabled={abriendo} onChange={evento => { setTiendaId(evento.target.value); setNumero(""); setError(""); }}>
                      <option value="">Selecciona una sucursal</option>
                      {tiendas.map(opcion => <option key={opcion.id} value={opcion.id}>{opcion.nombre}</option>)}
                    </select>
                  </label>
                )}
              </div>
              {tienda && (tienda.cajas === 1 ? <div><p className="text-sm text-zinc-600">Caja</p><p className="mt-1 font-medium text-zinc-950">Caja 1</p></div> : (
                <label className="block space-y-1.5 text-sm font-medium text-zinc-700">
                  <span>Caja</span>
                  <select className={campo} value={numero} disabled={abriendo} onChange={evento => { setNumero(evento.target.value); setError(""); }}>
                    <option value="">Selecciona una caja</option>
                    {Array.from({ length: tienda.cajas }, (_, indice) => indice + 1).map(opcion => (
                      <option key={opcion} value={opcion}>Caja {opcion}{tienda.sesiones.some(s => s.numero === opcion) ? " · Abierta" : ""}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {sesion && (
            <div className="space-y-3 rounded-xl border border-brand-gold/25 bg-brand-cream-light p-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-zinc-600">Abierta desde</dt><dd className="mt-0.5 font-medium text-zinc-950">{fechaApertura.format(new Date(sesion.apertura))}</dd></div>
                <div><dt className="text-zinc-600">Efectivo inicial</dt><dd className="mt-0.5 font-medium text-zinc-950">{bolivianos.format(Number(sesion.monto))}</dd></div>
              </dl>
              {sesion.anterior && <p className="text-sm text-brand-gold-text">Esta sesión sigue abierta desde un día anterior. Debe cerrarse antes de abrir otra en esta caja.</p>}
            </div>
          )}
          {tienda && caja > 0 && !sesion && (
            <form key={`${tienda.id}:${caja}`} onSubmit={abrir} className="space-y-4 border-t border-brand-gold/20 pt-5">
              <label className="block max-w-xs space-y-1.5 text-sm font-medium text-zinc-700">
                <span>Efectivo inicial (Bs)</span>
                <input type="text" name="monto" inputMode="decimal" required maxLength={15} defaultValue={tienda.fondos[caja] ?? "0"} aria-describedby="monto-ayuda" disabled={abriendo} className={campo} />
              </label>
              <p id="monto-ayuda" className="text-sm text-zinc-600">{tienda.fondos[caja] === undefined
                ? "Esta caja aún no tiene un arqueo previo. Confirma el efectivo con el que empieza."
                : "Se cargó el efectivo contado en el último arqueo. Puedes ajustarlo al efectivo con el que empieza la caja."}</p>
              <button disabled={abriendo} className="w-full rounded-xl bg-brand-gold px-5 py-2.5 text-sm font-semibold text-brand-gold-text hover:bg-brand-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2 disabled:opacity-60 sm:w-auto">
                {abriendo ? "Abriendo caja…" : "Abrir caja"}
              </button>
            </form>
          )}
          {error && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-red-700">{error}</p>
              <button type="button" onClick={actualizarEstado} className="rounded-sm text-sm font-semibold text-brand-pink-dark underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold">Actualizar estado</button>
            </div>
          )}
        </div>
      </section>
      {sesion && tienda?.tipo === "MINORISTA" && <CarritoMinorista key={sesion.id} caja={sesion.id} alCobrar={() => setRevisionHistorial(valor => valor + 1)} />}
      {tienda?.tipo === "MINORISTA" && <HistorialVentas key={tienda.id} tienda={tienda.id} revision={revisionHistorial} />}
      {sesion && tienda?.tipo === "MAYORISTA" && <p className="mt-5 text-sm text-zinc-600">El registro de ventas está habilitado para la sucursal minorista.</p>}
    </main>
  );
}
