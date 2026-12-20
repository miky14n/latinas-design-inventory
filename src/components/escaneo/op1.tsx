"use client";

import { ConexionEscaneo } from "./conexion";
import type { ProcesarLectura } from "./camara";
import { ConsultarEscaneo } from "./op2";

export function EscanerOP1({
  onScan,
  onClose,
  multiples = false,
}: {
  onScan: ProcesarLectura;
  onClose: () => void;
  multiples?: boolean;
}) {
  return (
    <ConexionEscaneo modalidad="TIEMPO_REAL" onScan={onScan} onClose={onClose} multiples={multiples}>
      {(datos) => <ConsultarEscaneo {...datos} intervalo={800} />}
    </ConexionEscaneo>
  );
}
