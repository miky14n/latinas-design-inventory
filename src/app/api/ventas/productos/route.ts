import { connection, NextResponse } from "next/server";
import { auth } from "@/lib/server/auth";
import { ProductosVentaError } from "./_lib/errors";
import { buscarClientes, buscarProductosVenta, configurarProductoVenta, historialVentas, registrarClienteVenta, registrarVenta } from "./_lib/service";

async function responder(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const altaCliente = request.method === "POST" && params.get("accion") === "registrar_cliente";
  try {
    const { data, error } = await auth.getSession();
    if (error || !data?.user.id) throw new ProductosVentaError("SESION", "Inicia sesión para continuar.");
    let resultado;
    if (altaCliente) {
      resultado = await registrarClienteVenta(data.user.id, await request.json().catch(() => null));
    } else if (request.method === "POST") {
      resultado = await registrarVenta(data.user.id, await request.json().catch(() => null));
    } else if (request.method === "PATCH") {
      resultado = await configurarProductoVenta(data.user.id, await request.json().catch(() => null));
    } else if (params.has("historial")) {
      resultado = await historialVentas(data.user.id, params.get("historial") ?? "");
    } else if (params.has("buscar_cliente")) {
      resultado = await buscarClientes(data.user.id, params);
    } else {
      resultado = await buscarProductosVenta(data.user.id, params);
    }
    return NextResponse.json(resultado, { status: altaCliente ? 201 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ProductosVentaError) {
      return NextResponse.json({ error: error.message }, { status: { SESION: 401, PERMISO: 403, DATOS: 400, CAJA: 409 }[error.code] });
    }
    if (request.method === "POST" && error instanceof Error && "code" in error &&
      error.code === "42P01" && error.message.includes("solicitud_venta")) {
      return NextResponse.json({ error: "El cobro aún no está habilitado. Pide a administración que complete la configuración de Ventas." }, { status: 409 });
    }
    if (request.method === "POST" && error instanceof Error && "code" in error && error.code === "P0001" &&
      /stock disponible insuficiente|excede el importe|requiere pago total|requiere precio y costo vigentes|caja abierta de la tienda/i.test(error.message)) {
      return NextResponse.json({ error: "La caja, el stock o el importe de la venta cambió. Revisa los datos antes de cobrar." }, { status: 409 });
    }
    console.error("Error en ventas", error);
    const mensaje = altaCliente ? "No se pudo confirmar el registro. Busca el cliente por teléfono o correo antes de intentar de nuevo." : request.method === "POST"
      ? "No se pudo confirmar el resultado del cobro. Reintenta la misma operación."
      : "No se pudo completar la operación. Inténtalo nuevamente.";
    return NextResponse.json({ error: mensaje }, { status: 500 });
  }
}

export const GET = responder;
export const POST = responder;
export const PATCH = responder;
