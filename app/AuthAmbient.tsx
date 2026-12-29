"use client";

import { useEffect, useRef } from "react";

export default function AuthAmbient() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const activeCanvas = canvas;

    let pointerX = window.innerWidth * 0.5;
    let pointerY = window.innerHeight * 0.45;
    let pointerActive = false;
    let frame = 0;

    function draw() {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const ratio = window.devicePixelRatio || 1;
        const width = window.innerWidth;
        const height = window.innerHeight;
        activeCanvas.width = Math.round(width * ratio);
        activeCanvas.height = Math.round(height * ratio);
        context!.setTransform(ratio, 0, 0, ratio, 0, 0);
        context!.clearRect(0, 0, width, height);

        for (let x = 14; x < width; x += 28) {
          for (let y = 14; y < height; y += 28) {
            const dx = x - pointerX;
            const dy = y - pointerY;
            const distance = Math.hypot(dx, dy);
            const influence = pointerActive ? Math.max(0, 1 - distance / 170) : 0;
            const glow = influence * influence;
            context!.beginPath();
            context!.arc(x, y, 1.3 + glow * 2.1, 0, Math.PI * 2);
            if (glow > 0.02) {
              const mix = x / Math.max(1, width);
              const red = Math.round(mix * 255);
              const green = Math.round(229 - mix * 183);
              const blue = Math.round(255 - mix * 108);
              context!.fillStyle = `rgba(${red},${green},${blue},${0.22 + glow * 0.72})`;
            } else {
              context!.fillStyle = "rgba(132,147,150,0.22)";
            }
            context!.fill();
          }
        }
      });
    }

    function movePointer(event: PointerEvent) {
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerActive = true;
      draw();
    }

    window.addEventListener("pointermove", movePointer, { passive: true });
    window.addEventListener("resize", draw);
    draw();
    return () => {
      window.removeEventListener("pointermove", movePointer);
      window.removeEventListener("resize", draw);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="auth-ambient" aria-hidden="true">
      <canvas ref={canvasRef} />
      <div className="auth-record"><div className="auth-record-label"><img src="/halfsong-logo.png" alt="" /></div></div>
      <span className="auth-orbit auth-orbit-one" />
      <span className="auth-orbit auth-orbit-two" />
      <span className="auth-frequency auth-frequency-one">▂▅▇▄▆▃▅▂▆▇▄▃▅</span>
      <span className="auth-frequency auth-frequency-two">♫</span>
    </div>
  );
}
