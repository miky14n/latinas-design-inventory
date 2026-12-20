import { CajaError } from "./errors";
import { abrirCaja, cerrarCaja, consultarAdministracion, consultarCaja, reabrirCaja } from "./repository";

export type FiltrosCierre = { tienda: string | null; caja: number | null; desde: string | null; hasta: string | null };
export type ArqueoCaja = { sesion: string; lineas: { metodo: string; contado: string; esperado: string }[]; motivo: string | null };

function esId(valor: unknown): valor is string {
  return typeof valor === "string" && /^[1-9]\d{0,18}$/.test(valor) && BigInt(valor) <= BigInt("9223372036854775807");
}

function leerFecha(fecha: string | null) {
  if (!fecha) return null;
  const dia = new Date(`${fecha}T00:00:00Z`);
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(dia.getTime()) || dia.toISOString().slice(0, 10) !== fecha) {
    throw new CajaError("DATOS", "Selecciona fechas válidas para consultar los cierres.");
  }
  return fecha;
}

export function obtenerCajasAdministracion(actor: string, params: URLSearchParams) {
  const tienda = params.get("tienda") || null;
  const numero = params.get("caja");
  const caja = numero ? Number(numero) : null;
  const desde = leerFecha(params.get("desde"));
  const hasta = leerFecha(params.get("hasta"));
  if ((tienda !== null && !esId(tienda)) || (caja !== null && (!Number.isInteger(caja) || caja < 1 || caja > 32767))) {
    throw new CajaError("DATOS", "Selecciona una sucursal y un número de caja válidos.");
  }
  if (desde && hasta && desde > hasta) throw new CajaError("DATOS", "La fecha inicial debe ser anterior o igual a la final.");
  return consultarAdministracion(actor, { tienda, caja, desde, hasta });
}

export async function obtenerEstadoCaja(actor: string) {
  return consultarCaja(actor);
}

export async function registrarApertura(actor: string, body: unknown, administracion = false) {
  const datos = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const { tienda, caja } = datos;
  const monto = typeof datos.monto === "string" ? datos.monto.trim().replace(",", ".") : "";
  if (!esId(tienda) || typeof caja !== "number" || !Number.isInteger(caja) || caja < 1 || caja > 32767) {
    throw new CajaError("DATOS", "Selecciona una sucursal y una caja válidas.");
  }
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(monto)) {
    throw new CajaError("DATOS", "Ingresa el monto inicial en efectivo con hasta dos decimales. Puedes ingresar cero.");
  }
  return abrirCaja(actor, { tienda, caja, monto }, administracion);
}

export function registrarCierre(actor: string, body: unknown) {
  const datos = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const { sesion } = datos;
  if (!esId(sesion) || !Array.isArray(datos.lineas) || datos.lineas.length < 2 || datos.lineas.length > 4) {
    throw new CajaError("DATOS", "Indica una sesión y completa el arqueo por medio de pago.");
  }

  const medios = new Set<string>();
  const lineas = datos.lineas.map((linea: unknown) => {
    const entrada = linea && typeof linea === "object" ? linea as Record<string, unknown> : {};
    const { metodo, esperado } = entrada;
    const importe = typeof entrada.contado === "string" ? entrada.contado.trim().replace(",", ".") : "";
    if (typeof metodo !== "string" || !["EFECTIVO", "QR", "TRANSFERENCIA", "TARJETA"].includes(metodo) || medios.has(metodo) ||
      typeof esperado !== "string" || !/^-?\d{1,24}\.\d{2}$/.test(esperado) || !/^\d{1,12}(?:\.\d{1,2})?$/.test(importe)) {
      throw new CajaError("DATOS", "Ingresa un importe válido, con hasta dos decimales, por cada medio de pago.");
    }
    medios.add(metodo);
    const [entero, decimal = ""] = importe.split(".");
    const contado = `${BigInt(entero)}.${decimal.padEnd(2, "0")}`;
    return { metodo, esperado, contado };
  });
  const motivo = typeof datos.motivo === "string" ? datos.motivo.trim() : "";
  if (motivo.length > 500 || (!motivo && lineas.some(l => l.esperado !== l.contado))) {
    throw new CajaError("DATOS", "Indica el motivo de la diferencia en el arqueo (hasta 500 caracteres).");
  }
  return cerrarCaja(actor, { sesion, lineas, motivo: motivo || null });
}

export function registrarReapertura(actor: string, body: unknown) {
  const datos = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const { sesion, cierre } = datos;
  const motivo = typeof datos.motivo === "string" ? datos.motivo.trim() : "";
  if (!esId(sesion) || typeof cierre !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(cierre) ||
    !Number.isFinite(Date.parse(cierre))) {
    throw new CajaError("DATOS", "Selecciona un cierre válido.");
  }
  if (!motivo || motivo.length > 500) throw new CajaError("DATOS", "Indica el motivo de la reapertura (hasta 500 caracteres).");
  return reabrirCaja(actor, { sesion, cierre, motivo });
}
