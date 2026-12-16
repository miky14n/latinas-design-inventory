"use client";

import { useEffect, useRef } from "react";
import {
  ConexionEscaneo,
  solicitarEscaneo,
  type DatosConexionEscaneo,
  type MensajeEscaneo,
} from "./conexion";

export function ConsultarEscaneo({
  intervalo,
  sesionId,
  onScan,
  setError,
  multiples,
  registrarFinalizador,
}: DatosConexionEscaneo & { intervalo: number }) {
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let activo = true;
    let timer: ReturnType<typeof setTimeout>;
    let cursor = "0";
    let finalizando = false;
    let consultaPendiente: Promise<void> | null = null;
    async function cargarMensajes(): Promise<number> {
      const respuesta = await solicitarEscaneo({ accion: "consultar", id: sesionId, lado: "COMPUTADORA", cursor });
      if (!activo) return 0;
      for (const mensaje of respuesta.mensajes as MensajeEscaneo[]) {
        cursor = mensaje.id;
        if (mensaje.tipo === "CODIGO") onScanRef.current(mensaje.contenido.codigo);
      }
      if (respuesta.estado === "COMPLETADA" && multiples) setError("El celular finalizó el escaneo. Puedes cerrar esta conexión.");
      return respuesta.mensajes.length;
    }
    registrarFinalizador(async () => {
      finalizando = true;
      clearTimeout(timer);
      try {
        if (consultaPendiente) await consultaPendiente;
        while (await cargarMensajes() === 30) { /* Recuperar todos los mensajes pendientes. */ }
      } catch (error) {
        finalizando = false;
        timer = setTimeout(consultar, intervalo);
        throw error;
      }
    });
    async function consultar() {
      try {
        consultaPendiente = cargarMensajes().then(() => {});
        await consultaPendiente;
        consultaPendiente = null;
        if (!activo || finalizando) return;
        timer = setTimeout(consultar, intervalo);
      } catch (error) {
        if (activo)
          setError(
            error instanceof Error
              ? error.message
              : "No se pudo consultar la sesión.",
          );
      } finally {
        consultaPendiente = null;
      }
    }
    void consultar();
    return () => {
      activo = false;
      clearTimeout(timer);
      registrarFinalizador(null);
    };
  }, [sesionId, intervalo, setError, multiples, registrarFinalizador]);
  return null;
}

export function EscanerOP2({
  onScan,
  onClose,
  multiples = false,
}: {
  onScan: (codigo: string) => void;
  onClose: () => void;
  multiples?: boolean;
}) {
  return (
    <ConexionEscaneo modalidad="CONSULTAS" onScan={onScan} onClose={onClose} multiples={multiples}>
      {(datos) => <ConsultarEscaneo {...datos} intervalo={2500} />}
    </ConexionEscaneo>
  );
}
