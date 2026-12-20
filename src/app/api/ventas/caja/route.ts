import { connection, NextResponse } from "next/server";
import { auth } from "@/lib/server/auth";
import { CajaError } from "./_lib/errors";
import { obtenerCajasAdministracion, obtenerEstadoCaja, registrarApertura, registrarCierre, registrarReapertura } from "./_lib/service";

async function responder(request: Request) {
  await connection();
  try {
    const { data, error } = await auth.getSession();
    if (error || !data?.user.id) throw new CajaError("SESION", "Inicia sesión para continuar.");
    const params = new URL(request.url).searchParams;
    const administracion = params.get("vista") === "administracion";
    let estado;
    if (request.method === "PATCH") {
      const datos = await request.json().catch(() => null);
      estado = params.get("accion") === "reabrir"
        ? await registrarReapertura(data.user.id, datos)
        : await registrarCierre(data.user.id, datos);
    } else if (request.method === "POST") {
      estado = await registrarApertura(data.user.id, await request.json().catch(() => null), administracion);
    } else {
      estado = administracion ? await obtenerCajasAdministracion(data.user.id, params) : await obtenerEstadoCaja(data.user.id);
    }
    return NextResponse.json(estado, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CajaError) {
      return NextResponse.json({ error: error.message }, { status: { SESION: 401, PERMISO: 403, DATOS: 400, CONFLICTO: 409 }[error.code] });
    }
    console.error("Error de caja", error);
    return NextResponse.json({ error: "No se pudo completar la operación de caja. Actualiza el estado antes de volver a intentarlo." }, { status: 500 });
  }
}

export const GET = responder;
export const POST = responder;
export const PATCH = responder;
