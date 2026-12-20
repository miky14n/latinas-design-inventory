"use client";

import { useEffect } from "react";
import type { ProcesarLectura } from "./camara";
import { ConsultarEscaneo } from "./op2";
import {
  ConexionEscaneo,
  ErrorConexionEscaneo,
  solicitarEscaneo,
  type DatosConexionEscaneo,
  type MensajeEscaneo,
} from "./conexion";

function ConexionWebRTC({
  sesionId,
  setEstado,
  setError,
}: DatosConexionEscaneo) {
  useEffect(() => {
    let activo = true;
    let timer: ReturnType<typeof setTimeout>;
    let cursor = "0";
    let reconectando = false;
    const candidatos: RTCIceCandidateInit[] = [];
    const peer = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    const canal = peer.createDataChannel("codigo");
    canal.onopen = () => {
      if (activo) setEstado("Celular conectado. Escanea el código.");
    };
    peer.onicecandidate = (event) => {
      if (event.candidate)
        void solicitarEscaneo({
          accion: "enviar",
          id: sesionId,
          lado: "COMPUTADORA",
          tipo: "CANDIDATO",
          contenido: event.candidate.toJSON(),
        }).catch(() => {});
    };

    async function consultar() {
      try {
        const respuesta = await solicitarEscaneo({
          accion: "consultar",
          id: sesionId,
          lado: "COMPUTADORA",
          cursor,
        });
        if (!activo) return;
        if (reconectando) {
          reconectando = false;
          setError("");
        }
        for (const mensaje of respuesta.mensajes as MensajeEscaneo[]) {
          cursor = mensaje.id;
          if (mensaje.tipo === "RESPUESTA") {
            await peer.setRemoteDescription({
              type: "answer",
              sdp: mensaje.contenido.sdp,
            });
            for (const candidato of candidatos)
              await peer.addIceCandidate(candidato);
          } else if (mensaje.tipo === "CANDIDATO") {
            if (peer.remoteDescription)
              await peer.addIceCandidate(mensaje.contenido);
            else candidatos.push(mensaje.contenido);
          }
        }
        if (activo && canal.readyState !== "open" && respuesta.estado !== "COMPLETADA") timer = setTimeout(consultar, 800);
      } catch (error) {
        if (!activo) return;
        if (error instanceof ErrorConexionEscaneo && error.status < 500 && error.status !== 429) {
          setError(error.message);
          return;
        }
        reconectando = true;
        setError("Se interrumpió la conexión. Reconectando…");
        timer = setTimeout(consultar, 2500);
      }
    }
    async function iniciar() {
      try {
        const oferta = await peer.createOffer();
        if (!activo) return;
        await peer.setLocalDescription(oferta);
        if (!activo) return;
        await solicitarEscaneo({
          accion: "enviar",
          id: sesionId,
          lado: "COMPUTADORA",
          tipo: "OFERTA",
          contenido: { type: oferta.type, sdp: oferta.sdp },
        });
        if (activo) await consultar();
      } catch (error) {
        if (activo)
          setError(
            error instanceof Error
              ? error.message
              : "No se pudo preparar la conexión.",
          );
      }
    }
    void iniciar();
    return () => {
      activo = false;
      clearTimeout(timer);
      peer.close();
    };
  }, [sesionId, setEstado, setError]);
  return null;
}

export function EscanerOP3({
  onScan,
  onClose,
  multiples = false,
}: {
  onScan: ProcesarLectura;
  onClose: () => void;
  multiples?: boolean;
}) {
  return (
    <ConexionEscaneo modalidad="WEBRTC" onScan={onScan} onClose={onClose} multiples={multiples}>
      {(datos) => <>
        <ConexionWebRTC {...datos} />
        <ConsultarEscaneo {...datos} intervalo={800} />
      </>}
    </ConexionEscaneo>
  );
}
