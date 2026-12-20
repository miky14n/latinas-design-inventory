"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AvisoEscaneo, useConfirmacionEscaneo, type ProcesarLectura } from "./camara";

export type MensajeEscaneo = {
  id: string;
  tipo: string;
  contenido: Record<string, string>;
};
type Modalidad = "TIEMPO_REAL" | "CONSULTAS" | "WEBRTC";
export type DatosConexionEscaneo = {
  sesionId: string;
  onScan: ProcesarLectura;
  setEstado: (estado: string) => void;
  setError: (error: string) => void;
  multiples: boolean;
  registrarFinalizador: (fn: (() => Promise<void>) | null) => void;
};

export class ErrorConexionEscaneo extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function solicitarEscaneo(body: object) {
  const response = await fetch("/api/escaneo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ErrorConexionEscaneo(data?.error || "No se pudo conectar.", response.status);
  if (!data) throw new Error("No se pudo leer la respuesta.");
  return data;
}

export function ConexionEscaneo({
  modalidad,
  onScan,
  onClose,
  multiples = false,
  children,
}: {
  modalidad: Modalidad;
  onScan: ProcesarLectura;
  onClose: () => void;
  multiples?: boolean;
  children: (datos: DatosConexionEscaneo) => ReactNode;
}) {
  const [qr, setQr] = useState("");
  const confirmacion = useConfirmacionEscaneo();
  const [error, setError] = useState("");
  const [estado, setEstado] = useState("Preparando enlace…");
  const [direccion, setDireccion] = useState("");
  const [finalizando, setFinalizando] = useState(false);
  const [finalizarLecturas, setFinalizarLecturas] = useState<(() => Promise<void>) | null>(null);
  const registrarFinalizador = useCallback((fn: (() => Promise<void>) | null) => { setFinalizarLecturas(() => fn); }, []);
  const [enlace, setEnlace] = useState<{ id: string; token: string } | null>(
    null,
  );
  useEffect(() => {
    let activo = true;
    let sesionId = "";
    async function iniciar() {
      try {
        const datos = await solicitarEscaneo({ accion: "crear", modalidad, multiples });
        sesionId = datos.id;
        if (!activo) {
          await solicitarEscaneo({
            accion: "cerrar",
            id: datos.id,
            lado: "COMPUTADORA",
          });
          return;
        }
        const esLocal = ["localhost", "127.0.0.1", "[::1]"].includes(
          location.hostname,
        );
        const origen = esLocal ? datos.direccionRed || "" : location.origin;
        setDireccion(origen);
        setEnlace({ id: datos.id, token: datos.token });
        setEstado("Escanea el código QR con tu celular y abre el enlace para activar la cámara.");
        if (!origen) setError("No se pudo conectar el celular. Accede a la aplicación desde una dirección disponible para ambos dispositivos e inténtalo nuevamente.");
      } catch (error) {
        if (activo)
          setError(
            error instanceof Error
              ? error.message
              : "No se pudo preparar el enlace.",
          );
      }
    }
    void iniciar();
    return () => {
      activo = false;
      if (sesionId)
        void solicitarEscaneo({
          accion: "cerrar",
          id: sesionId,
          lado: "COMPUTADORA",
        }).catch(() => {});
    };
  }, [modalidad, multiples]);

  useEffect(() => {
    if (!enlace || !direccion) return;
    const credenciales = enlace;
    let activo = true;
    async function generar() {
      try {
        const url = new URL(direccion);
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.pathname !== "/" ||
          url.search ||
          url.hash ||
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        ) {
          throw new Error(
            "Usa una dirección de red o HTTPS accesible desde el celular.",
          );
        }
        url.pathname = "/escanear";
        url.hash = new URLSearchParams(credenciales).toString();
        const imagen = await QRCode.toDataURL(url.toString(), {
          width: 280,
          margin: 2,
        });
        if (activo) {
          setQr(imagen);
          setError("");
        }
      } catch (error) {
        if (activo) {
          setQr("");
          setError(
            error instanceof Error ? error.message : "Dirección inválida.",
          );
        }
      }
    }
    void generar();
    return () => {
      activo = false;
    };
  }, [direccion, enlace]);

  return (
    <section
      className="mt-3 rounded-xl border border-zinc-200 p-4"
      aria-label="Conectar celular"
    >
      <p role="status" className="text-sm text-zinc-700">
        {estado}
      </p>
      {direccion.startsWith("http://") && (
        <p className="mt-2 text-sm text-amber-800">
          Para usar la cámara del celular, abre la aplicación mediante una conexión segura (HTTPS).
        </p>
      )}
      {qr && (
        <Image
          src={qr}
          alt="QR para abrir el escáner en el celular"
          width={224}
          height={224}
          unoptimized
          className="mt-3 h-56 w-56"
        />
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {confirmacion.visible && <AvisoEscaneo onClose={confirmacion.cerrar} />}
      {enlace && children({
        sesionId: enlace.id, setEstado, setError, multiples, registrarFinalizador,
        onScan: async (codigo) => {
          const agregado = await onScan(codigo);
          if (agregado) confirmacion.confirmar();
          return agregado;
        },
      })}
      <button
        type="button"
        disabled={finalizando}
        onClick={async () => {
          setFinalizando(true);
          try {
            await finalizarLecturas?.();
            onClose();
          } catch {
            setError("No se pudieron recuperar las últimas lecturas. Inténtalo nuevamente.");
            setFinalizando(false);
          }
        }}
        className="mt-3 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
      >
        {multiples ? "Finalizar" : "Cerrar"}
      </button>
    </section>
  );
}
