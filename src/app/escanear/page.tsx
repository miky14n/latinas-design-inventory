"use client";

import type { IScannerControls } from "@zxing/browser";
import {
  ChecksumException,
  FormatException,
  NotFoundException,
} from "@zxing/library";
import { crearLectorCodigos, restriccionesCamara, useConfirmacionEscaneo } from "@/components/escaneo/camara";
import { ErrorConexionEscaneo, solicitarEscaneo } from "@/components/escaneo/conexion";
import { useEffect, useRef, useState } from "react";

type Mensaje = { id: string; tipo: string; contenido: Record<string, string> };

export default function Escanear() {
  const video = useRef<HTMLVideoElement>(null);
  const scanner = useRef<IScannerControls | null>(null);
  const peer = useRef<RTCPeerConnection | null>(null);
  const credenciales = useRef({ id: "", token: "" });
  const montado = useRef(false);
  const iniciando = useRef(false);
  const bloqueado = useRef(false);
  const cerrando = useRef(false);
  const pendientesEnvio = useRef<{ codigo: string; lecturaId: string }[]>([]);
  const finalizada = useRef(false);
  const [modalidad, setModalidad] = useState("");
  const [mensaje, setMensaje] = useState("Conectando…");
  const [abriendo, setAbriendo] = useState(false);
  const [conectado, setConectado] = useState(false);
  const [multiples, setMultiples] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState(false);
  const { aceptar } = useConfirmacionEscaneo();

  useEffect(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const id = params.get("id") || credenciales.current.id;
    const token = params.get("token") || credenciales.current.token;
    montado.current = true;
    credenciales.current = { id, token };
    history.replaceState(null, "", location.pathname);
    let activo = true;
    let timer: ReturnType<typeof setTimeout>;
    let cursor = "0";
    const pendientes: RTCIceCandidateInit[] = [];
    const enviar = (body: object) => solicitarEscaneo({ id, token, lado: "CELULAR", ...body });
    let reconectando = false;
    async function consultar() {
      try {
        const result = await enviar({ accion: "consultar", cursor });
        if (!activo || finalizada.current) return;
        if (result.estado === "COMPLETADA") {
          if (bloqueado.current || cerrando.current) {
            timer = setTimeout(consultar, 800);
            return;
          }
          finalizada.current = true;
          scanner.current?.stop();
          scanner.current = null;
          setModalidad("");
          setErrorEnvio(false);
          setMensaje(pendientesEnvio.current.length
            ? "La sesión terminó con lecturas sin confirmar. Revisa la lista en la computadora."
            : "Escaneo finalizado.");
          return;
        }
        if (reconectando) {
          reconectando = false;
          setMensaje("Conexión recuperada.");
        }
        setModalidad(result.modalidad);
        setMultiples(result.multiples === true);
        if (result.modalidad !== "WEBRTC") {
          if (cursor === "0") setMensaje("Listo para escanear.");
          cursor = "1";
          timer = setTimeout(consultar, 2500);
          return;
        }
        if (!peer.current) {
          peer.current = new RTCPeerConnection({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
          });
          peer.current.ondatachannel = (e) => {
            e.channel.onopen = () => {
              if (activo) {
                setConectado(true);
                setMensaje("Conectado. Abre la cámara.");
              }
            };
            e.channel.onclose = () => {
              if (activo) {
                setConectado(false);
                setMensaje("Se perdió la conexión con la computadora.");
              }
            };
          };
          peer.current.onicecandidate = (e) => {
            if (e.candidate)
              void enviar({
                accion: "enviar",
                tipo: "CANDIDATO",
                contenido: e.candidate.toJSON(),
              }).catch(() => {});
          };
        }
        for (const item of result.mensajes as Mensaje[]) {
          cursor = item.id;
          if (item.tipo === "OFERTA") {
            await peer.current.setRemoteDescription({
              type: "offer",
              sdp: item.contenido.sdp,
            });
            for (const candidato of pendientes)
              await peer.current.addIceCandidate(candidato);
            const respuesta = await peer.current.createAnswer();
            await peer.current.setLocalDescription(respuesta);
            await enviar({
              accion: "enviar",
              tipo: "RESPUESTA",
              contenido: { type: respuesta.type, sdp: respuesta.sdp },
            });
          } else if (item.tipo === "CANDIDATO") {
            if (peer.current.remoteDescription)
              await peer.current.addIceCandidate(item.contenido);
            else pendientes.push(item.contenido);
          }
        }
        timer = setTimeout(consultar, 800);
      } catch (e) {
        if (activo && !finalizada.current) {
          if (!(e instanceof ErrorConexionEscaneo) || e.status >= 500 || e.status === 429) {
            if (!reconectando) setMensaje("Se interrumpió la conexión. Reconectando…");
            reconectando = true;
            timer = setTimeout(consultar, 2500);
            return;
          }
          scanner.current?.stop();
          scanner.current = null;
          setModalidad("");
          setErrorEnvio(false);
          setMensaje(e instanceof Error ? e.message : "No se pudo conectar.");
        }
      }
    }
    void consultar();
    return () => {
      activo = false;
      montado.current = false;
      clearTimeout(timer);
      scanner.current?.stop();
      peer.current?.close();
      peer.current = null;
    };
  }, []);

  async function abrir() {
    if (!video.current || iniciando.current || scanner.current) return;
    if (!window.isSecureContext) {
      setMensaje(
        "Para usar la cámara, abre el enlace de escaneo mediante HTTPS.",
      );
      return;
    }
    iniciando.current = true;
    setAbriendo(true);
    try {
      let leido = false;
      const lector = crearLectorCodigos();
      const controlesCamara = await lector.decodeFromConstraints(
        restriccionesCamara,
        video.current,
        (resultado, scanError, controles) => {
          if (!montado.current || finalizada.current || cerrando.current) return;
          if (
            scanError &&
            !(
              scanError instanceof NotFoundException ||
              scanError instanceof ChecksumException ||
              scanError instanceof FormatException
            )
          ) {
            controles.stop();
            scanner.current = null;
            if (montado.current)
              setMensaje(
                "La lectura se interrumpió. Intenta abrir la cámara nuevamente.",
              );
            return;
          }
          if (!resultado || (!multiples && leido)) return;
          const codigo = resultado.getText();
          if (multiples && !aceptar(codigo)) return;
          leido = true;
          if (!multiples) {
            controles.stop();
            scanner.current = null;
          }
          pendientesEnvio.current.push({ codigo, lecturaId: crypto.randomUUID() });
          void enviarLecturas();
        },
      );
      if (montado.current && !finalizada.current && (!leido || multiples)) scanner.current = controlesCamara;
      else controlesCamara.stop();
    } catch {
      if (montado.current)
        setMensaje("No se pudo abrir la cámara. Revisa los permisos.");
    } finally {
      iniciando.current = false;
      if (montado.current) setAbriendo(false);
    }
  }

  async function enviarLecturas() {
    if (bloqueado.current || finalizada.current || cerrando.current) return;
    bloqueado.current = true;
    setEnviando(true);
    setErrorEnvio(false);
    try {
      while (montado.current && pendientesEnvio.current.length) {
        await solicitarEscaneo({
          ...credenciales.current,
          lado: "CELULAR",
          accion: "enviar",
          tipo: "CODIGO",
          contenido: pendientesEnvio.current[0],
        });
        pendientesEnvio.current.shift();
      }
      if (!montado.current) return;
      setMensaje(multiples ? "Lecturas enviadas. Sigue escaneando." : "Código enviado a la computadora.");
      if (!multiples) {
        finalizada.current = true;
        setModalidad("");
      }
    } catch {
      if (montado.current) {
        setErrorEnvio(true);
        setMensaje("Hay lecturas pendientes de envío. Reintenta antes de finalizar.");
      }
    } finally {
      bloqueado.current = false;
      if (montado.current) setEnviando(false);
    }
  }

  async function finalizar() {
    if (bloqueado.current || cerrando.current || pendientesEnvio.current.length) return;
    cerrando.current = true;
    setEnviando(true);
    try {
      const res = await fetch("/api/escaneo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...credenciales.current, lado: "CELULAR", accion: "finalizar" }),
      });
      if (!res.ok) throw new Error("No se pudo finalizar la sesión. Inténtalo nuevamente.");
      finalizada.current = true;
      scanner.current?.stop();
      scanner.current = null;
      setModalidad("");
      setMensaje("Escaneo finalizado.");
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo finalizar el escaneo.");
    } finally {
      cerrando.current = false;
      setEnviando(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-lg space-y-4 px-4 py-8">
      <h1 className="text-xl font-semibold">Escanear código</h1>
      <p role="status" className="text-sm text-zinc-600">
        {mensaje}
      </p>
      <video
        ref={video}
        muted
        playsInline
        className="aspect-[3/4] max-h-[65dvh] w-full rounded-xl bg-zinc-950 object-cover sm:aspect-video sm:max-h-none sm:object-contain"
      />
      {errorEnvio && <button type="button" onClick={enviarLecturas} disabled={enviando} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm">Reintentar envío</button>}
      {modalidad && (
        <button
          type="button"
          disabled={abriendo || errorEnvio || (modalidad === "WEBRTC" && !conectado)}
          onClick={abrir}
          className="rounded-lg bg-zinc-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Abrir cámara
        </button>
      )}
      {modalidad && multiples && <button type="button" onClick={finalizar} disabled={enviando || abriendo || errorEnvio} className="ml-2 rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50">Finalizar</button>}
    </main>
  );
}
