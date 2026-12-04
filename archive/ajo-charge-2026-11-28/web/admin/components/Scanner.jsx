// Camera QR scanner for the attendant's phone or the station tablet.
// Uses the browser's built-in BarcodeDetector where it exists (Android Chrome), and jsQR everywhere else (iPhone, iPad).
import { useEffect, useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Spinner } from "../../shared/components/ui.jsx";

const MESSAGES = {
  insecure: "The camera only works on a secure (https) address. Use the phone number box below for now.",
  blocked: "Camera access is blocked. Allow the camera for this site in your browser settings, then reload.",
  unsupported: "No camera found on this device. Use the phone number box below.",
};

export default function Scanner({ onCode, paused, onStatus }) {
  const video = useRef(null);
  const canvas = useRef(null);
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  const [status, setStatus] = useState("starting");

  pausedRef.current = paused;
  onCodeRef.current = onCode;

  useEffect(() => {
    if (onStatus) onStatus(status);
  }, [status, onStatus]);

  useEffect(() => {
    let stream;
    let timer;
    let stopped = false;
    let detector = null;
    let jsQR = null; // loaded only when the built-in reader is missing (e.g. iPhone)

    async function read() {
      const v = video.current;
      if (!v || v.readyState < 2 || !v.videoWidth) return null;
      if (detector) {
        try {
          const codes = await detector.detect(v);
          return codes[0]?.rawValue || null;
        } catch {
          detector = null; // fall back to jsQR
        }
      }
      const w = Math.min(720, v.videoWidth);
      const h = Math.round((v.videoHeight * w) / v.videoWidth);
      const c = canvas.current;
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(v, 0, 0, w, h);
      if (!jsQR) jsQR = (await import("jsqr")).default;
      const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      return found ? found.data : null;
    }

    async function tick() {
      if (stopped) return;
      if (!pausedRef.current) {
        const text = await read();
        if (text && !stopped && !pausedRef.current) onCodeRef.current(text);
      }
      timer = setTimeout(tick, 160);
    }

    async function start() {
      if (!window.isSecureContext) return setStatus("insecure");
      if (!navigator.mediaDevices?.getUserMedia) return setStatus("unsupported");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        return setStatus(e && e.name === "NotAllowedError" ? "blocked" : "unsupported");
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return undefined;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => {});
      if ("BarcodeDetector" in window) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats();
          if (formats.includes("qr_code")) detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        } catch {
          detector = null;
        }
      }
      setStatus("ready");
      tick();
      return undefined;
    }

    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className={`scanner scanner-${status}`}>
      <video ref={video} playsInline muted autoPlay aria-hidden="true" />
      <canvas ref={canvas} hidden />
      {status === "ready" ? (
        <div className="scanner-frame" aria-hidden="true"><i /><i /><i /><i /></div>
      ) : (
        <div className="scanner-msg">
          {status === "starting" ? <><Spinner /><span>Starting the camera…</span></> : (
            <><Icon name="camera" size={30} /><span>{MESSAGES[status]}</span></>
          )}
        </div>
      )}
    </div>
  );
}
