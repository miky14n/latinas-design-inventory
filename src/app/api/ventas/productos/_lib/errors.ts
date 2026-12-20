export class ProductosVentaError extends Error {
  constructor(public readonly code: "SESION" | "PERMISO" | "DATOS" | "CAJA", message: string) {
    super(message);
  }
}
