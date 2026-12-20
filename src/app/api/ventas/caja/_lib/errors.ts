export class CajaError extends Error {
  constructor(public readonly code: "SESION" | "PERMISO" | "DATOS" | "CONFLICTO", message: string) {
    super(message);
  }
}
