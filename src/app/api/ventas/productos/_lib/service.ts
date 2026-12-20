import { ProductosVentaError } from "./errors";
import { cobrarVenta, consultarHistorial, consultarProductos, crearClienteVenta, guardarConfiguracionVenta, listarClientes } from "./repository";

export type ConfirmarVenta = {
  caja: string; cliente: string | null; lineas: { variante_id: string; cantidad: number }[];
  metodo: "EFECTIVO" | "QR"; referencia: string | null; importe: string; clave: string;
};

function esId(valor: unknown): valor is string {
  return typeof valor === "string" && /^[1-9]\d{0,18}$/.test(valor) && BigInt(valor) <= BigInt("9223372036854775807");
}

export function historialVentas(actor: string, tienda: string) {
  if (!esId(tienda)) throw new ProductosVentaError("DATOS", "Selecciona una sucursal válida.");
  return consultarHistorial(actor, tienda);
}

export function configurarProductoVenta(actor: string, body: unknown) {
  const datos = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const { caja, producto } = datos;
  if (!esId(caja) || !esId(producto)) throw new ProductosVentaError("DATOS", "Selecciona una caja y un producto válidos.");

  function monto(valor: unknown, nombre: string) {
    if (valor === null) return null;
    const texto = typeof valor === "string" ? valor.trim().replace(",", ".") : "";
    if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(texto) || (nombre === "precio" && Number(texto) === 0)) {
      throw new ProductosVentaError("DATOS", `Ingresa un ${nombre} válido en bolivianos con hasta dos decimales.`);
    }
    return texto;
  }
  const precio = monto(datos.precio, "precio");
  const costo = monto(datos.costo, "costo");
  if (precio === null && costo === null) throw new ProductosVentaError("DATOS", "Indica el precio o el costo que falta.");
  return guardarConfiguracionVenta(actor, { caja, producto, precio, costo });
}

export function buscarProductosVenta(actor: string, params: URLSearchParams) {
  const caja = params.get("caja") ?? "";
  const buscar = (params.get("buscar") ?? "").trim();
  const exacto = params.get("codigo") === "1";
  if (!/^[1-9]\d{0,18}$/.test(caja) || BigInt(caja) > BigInt("9223372036854775807") || !buscar || buscar.length > 200) {
    throw new ProductosVentaError("DATOS", "Selecciona una caja e ingresa un nombre o código válido.");
  }
  return consultarProductos(actor, caja, buscar, exacto);
}

export function buscarClientes(actor: string, params: URLSearchParams) {
  const caja = params.get("caja") ?? "";
  const buscar = (params.get("buscar") ?? "").trim();
  if (!/^[1-9]\d{0,18}$/.test(caja) || BigInt(caja) > BigInt("9223372036854775807") || buscar.length > 120) {
    throw new ProductosVentaError("DATOS", "Selecciona una caja e ingresa un texto de búsqueda válido.");
  }
  return listarClientes(actor, caja, buscar);
}

export function registrarClienteVenta(actor: string, body: unknown) {
  const datos = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const { caja } = datos;
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
  const apellido = typeof datos.apellido === "string" ? datos.apellido.trim() : "";
  const telefono = typeof datos.telefono === "string" ? datos.telefono.trim().replace(/[\s().-]/g, "") : "";
  const email = typeof datos.email === "string" ? datos.email.trim().toLowerCase() : "";
  if (!esId(caja) || !nombre || nombre.length > 100 || apellido.length > 100) {
    throw new ProductosVentaError("DATOS", "Ingresa un nombre válido. El nombre y el apellido admiten hasta 100 caracteres.");
  }
  if (!telefono && !email) throw new ProductosVentaError("DATOS", "Ingresa un teléfono o un correo para registrar al cliente.");
  if (telefono && !/^\+?\d{6,15}$/.test(telefono)) throw new ProductosVentaError("DATOS", "Ingresa un teléfono válido de 6 a 15 dígitos.");
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new ProductosVentaError("DATOS", "Ingresa un correo electrónico válido.");
  }
  return crearClienteVenta(actor, { caja, nombre, apellido: apellido || null, telefono: telefono || null, email: email || null });
}

export function registrarVenta(actor: string, body: unknown) {
  const datos = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const { caja, cliente, metodo, referencia, lineas, importe, clave } = datos;
  if (!esId(caja) || (cliente !== null && !esId(cliente)) ||
    typeof clave !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clave) ||
    (metodo !== "EFECTIVO" && metodo !== "QR") || !Array.isArray(lineas) || !lineas.length || lineas.length > 100) {
    throw new ProductosVentaError("DATOS", "Revisa la caja, el cliente, el pago y los productos de la venta.");
  }
  const variantes = new Set<string>();
  const items = lineas.map((linea: unknown) => {
    const item = linea && typeof linea === "object" ? linea as Record<string, unknown> : {};
    if (!esId(item.variante_id) ||
      typeof item.cantidad !== "number" || !Number.isSafeInteger(item.cantidad) || item.cantidad < 1 || item.cantidad > 2147483647 || variantes.has(item.variante_id)) {
      throw new ProductosVentaError("DATOS", "El carrito contiene una variante o cantidad no válida.");
    }
    variantes.add(item.variante_id);
    return { variante_id: item.variante_id, cantidad: item.cantidad };
  });
  if (typeof importe !== "string" || !/^(?:0|[1-9]\d{0,11})\.\d{2}$/.test(importe) || importe === "0.00" ||
    (metodo === "QR" && (typeof referencia !== "string" || !referencia.trim() || referencia.trim().length > 120)) ||
    (metodo === "EFECTIVO" && referencia !== null)) {
    throw new ProductosVentaError("DATOS", metodo === "QR" ? "Ingresa la referencia del pago QR." : "El importe de la venta no es válido.");
  }
  return cobrarVenta(actor, {
    caja, cliente, lineas: items.sort((a, b) => a.variante_id.localeCompare(b.variante_id)), metodo,
    referencia: typeof referencia === "string" ? referencia.trim() : null, importe,
    clave: clave.toLowerCase(),
  });
}
