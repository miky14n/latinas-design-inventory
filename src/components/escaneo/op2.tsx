"use client";

import { useEffect, useRef } from "react";
import type { ProcesarLectura } from "./camara";
import {
  ConexionEscaneo,
  ErrorConexionEscaneo,
  solicitarEscaneo,
  type DatosConexionEscaneo,
  type MensajeEscaneo,
} from "./conexion";

export function ConsultarEscaneo({
  intervalo,
  sesionId,
  onScan,
  setEstado,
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
    let consultaPendiente: Promise<unknown> | null = null;
    let reconectando = false;
    async function cargarMensajes(accion = "consultar") {
      const respuesta = await solicitarEscaneo({ accion, id: sesionId, lado: "COMPUTADORA", cursor });
      if (!activo) return { cantidad: 0, completada: true };
      if (reconectando) {
        reconectando = false;
        setError("");
      }
      for (const mensaje of respuesta.mensajes as MensajeEscaneo[]) {
        cursor = mensaje.id;
        if (mensaje.tipo === "CODIGO") await onScanRef.current(mensaje.contenido.codigo);
      }
      const completada = respuesta.estado === "COMPLETADA";
      if (completada && multiples && !finalizando) setEstado("El celular finalizó el escaneo.");
      return { cantidad: respuesta.mensajes.length, completada };
    }
    registrarFinalizador(async () => {
      finalizando = true;
      clearTimeout(timer);
      try {
        await consultaPendiente?.catch(() => {});
        let pagina = await cargarMensajes("finalizar");
        while (pagina.cantidad === 30) pagina = await cargarMensajes();
      } catch (error) {
        finalizando = false;
        timer = setTimeout(consultar, intervalo);
        throw error;
      }
    });
    async function consultar() {
      try {
        const consulta = cargarMensajes();
        consultaPendiente = consulta;
        const pagina = await consulta;
        if (!activo || finalizando) return;
        if (!pagina.completada || pagina.cantidad === 30) {
          timer = setTimeout(consultar, pagina.cantidad === 30 ? 0 : intervalo);
        }
      } catch (error) {
        if (!activo || finalizando) return;
        if (error instanceof ErrorConexionEscaneo && error.status < 500 && error.status !== 429) {
          setError(error.message);
          return;
        }
        reconectando = true;
        setError("Se interrumpió la conexión. Reconectando…");
        timer = setTimeout(consultar, Math.max(intervalo, 2500));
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
  }, [sesionId, intervalo, setError, setEstado, multiples, registrarFinalizador]);
  return null;
}

export function EscanerOP2({
  onScan,
  onClose,
  multiples = false,
}: {
  onScan: ProcesarLectura;
  onClose: () => void;
  multiples?: boolean;
}) {
  return (
    <ConexionEscaneo modalidad="CONSULTAS" onScan={onScan} onClose={onClose} multiples={multiples}>
      {(datos) => <ConsultarEscaneo {...datos} intervalo={2500} />}
    </ConexionEscaneo>
  );
}
