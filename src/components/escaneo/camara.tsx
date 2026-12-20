"use client";

import { BrowserCodeReader, type IScannerControls } from "@zxing/browser";
import { AztecCodeReader, ChecksumException, Code128Reader, DataMatrixReader, FormatException, MaxiCodeReader, MicroQRCodeReader, MultiFormatOneDReader, NotFoundException, PDF417Reader, QRCodeReader, ReaderException, type Reader } from "@zxing/library";
import { useEffect, useRef, useState } from "react";

export function useConfirmacionEscaneo() {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ultimo = useRef<{ codigo: string; visto: number } | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function aceptar(codigo: string) {
    const ahora = Date.now();
    const anterior = ultimo.current;
    if (anterior?.codigo === codigo && ahora - anterior.visto < 900) {
      anterior.visto = ahora;
      return false;
    }
    ultimo.current = { codigo, visto: ahora };
    return true;
  }

  function confirmar() {
    setVisible(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(false), 1500);
    try {
      const audio = new AudioContext();
      const tono = audio.createOscillator();
      const volumen = audio.createGain();
      tono.frequency.value = 880;
      volumen.gain.setValueAtTime(0.08, audio.currentTime);
      volumen.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
      tono.connect(volumen).connect(audio.destination);
      tono.start();
      tono.stop(audio.currentTime + 0.12);
      tono.onended = () => { void audio.close(); };
    } catch { /* El sonido es opcional si el navegador lo bloquea. */ }
    navigator.vibrate?.(80);
  }

  return { visible, cerrar: () => setVisible(false), aceptar, confirmar };
}

export function AvisoEscaneo({ onClose }: { onClose: () => void }) {
  return <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
    <span>Escaneo realizado.</span>
    <button type="button" onClick={onClose} aria-label="Cerrar aviso" className="rounded px-2 py-1 font-semibold hover:bg-emerald-100">×</button>
  </div>;
}

export type ProcesarLectura = (codigo: string) => Promise<boolean>;

type Props = {
  onScan: ProcesarLectura;
  onClose: () => void;
  multiples?: boolean;
};

export const restriccionesCamara: MediaStreamConstraints = {
  audio: false,
  video: {
    facingMode: { ideal: "environment" },
    width: { ideal: 1280, max: 1280 },
    height: { ideal: 720, max: 1280 },
  },
};

// Code 128 y QR se buscan en cada fotograma; los otros formatos, cada cuatro.
// ZXing 0.23 registra como inesperados los errores normales de cada lector.
export function crearLectorCodigos() {
  const prioritarios: Reader[] = [new Code128Reader(), new QRCodeReader()];
  const secundarios: Reader[] = [new MultiFormatOneDReader(), new MicroQRCodeReader(), new DataMatrixReader(), new AztecCodeReader(), new PDF417Reader(), new MaxiCodeReader()];
  let intentos = 0;
  const lector: Reader = {
    decode(imagen, hints) {
      const lectores = ++intentos % 4 === 0 ? [...prioritarios, ...secundarios] : prioritarios;
      for (const candidato of lectores) {
        try { return candidato.decode(imagen, hints); }
        catch (error) {
          if (error instanceof NotFoundException || error instanceof ChecksumException || error instanceof FormatException || error instanceof ReaderException) continue;
          throw error;
        }
      }
      throw new NotFoundException();
    },
    reset() { for (const candidato of [...prioritarios, ...secundarios]) candidato.reset(); intentos = 0; },
  };
  return new BrowserCodeReader(lector, new Map(), { delayBetweenScanAttempts: 100 });
}

export function CamaraEscaneo({ onScan, onClose, multiples = false }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const received = useRef(false);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const confirmacion = useConfirmacionEscaneo();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controls.current?.stop();
    };
  }, []);

  async function abrirCamara() {
    if (!video.current || loading || controls.current) return;
    setError("");
    setLoading(true);
    try {
      const reader = crearLectorCodigos();
      const scanner = await reader.decodeFromConstraints(
        restriccionesCamara,
        video.current,
        (result, scanError, scannerControls) => {
          if (scanError && !(scanError instanceof NotFoundException || scanError instanceof ChecksumException || scanError instanceof FormatException)) {
            if (mounted.current) setError("La lectura se interrumpió. Cierra el escáner e inténtalo nuevamente.");
            return;
          }
          if (!result || (!multiples && received.current)) return;
          const codigo = result.getText();
          if (multiples && !confirmacion.aceptar(codigo)) return;
          received.current = true;
          if (!multiples) scannerControls.stop();
          void onScan(codigo).then((agregado) => {
            if (agregado && mounted.current) confirmacion.confirmar();
          });
        },
      );
      if ((received.current && !multiples) || !mounted.current) scanner.stop();
      else controls.current = scanner;
    } catch {
      if (mounted.current) setError("No se pudo abrir la cámara. Comprueba los permisos e inténtalo de nuevo.");
    } finally {
      if (mounted.current) setLoading(false);
    }
  }

  return <section aria-label="Escanear código" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
    <video ref={video} muted playsInline className="aspect-[3/4] max-h-[60dvh] w-full rounded-lg bg-zinc-950 object-cover sm:aspect-video sm:max-h-none sm:object-contain" />
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {confirmacion.visible && <AvisoEscaneo onClose={confirmacion.cerrar} />}
    <div className="flex gap-3">
      <button type="button" onClick={abrirCamara} disabled={loading} className="rounded-lg bg-zinc-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {loading ? "Abriendo cámara…" : "Abrir cámara"}
      </button>
      <button type="button" onClick={() => { controls.current?.stop(); onClose(); }} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm">{multiples ? "Finalizar" : "Cerrar"}</button>
    </div>
  </section>;
}
