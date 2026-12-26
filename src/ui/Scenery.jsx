import { useEffect, useRef } from "react";

export default function Scenery({ wallpaper }) {
  const { video, live, effect, url } = wallpaper;
  const media = useRef(null);
  useEffect(() => {
    const el = media.current;
    if (!el || !live) return;
    const ctx = video ? null : el.getContext("2d");
    let frame,
      previous = 0,
      time = 0,
      visible = true;
    function draw(now) {
      if (now - previous >= 1000 / 24) {
        time += Math.min(now - previous, 100) / 1000;
        paintScene(ctx, effect, time);
        previous = now;
      }
      frame = requestAnimationFrame(draw);
    }
    function stop() {
      cancelAnimationFrame(frame);
      if (video) el.pause();
    }
    function update() {
      stop();
      if (!visible || document.hidden) return;
      if (video)
        el.play().catch(() => {
          /* Autoplay may be blocked. Keep the still frame. */
        });
      else if (ctx) frame = requestAnimationFrame(draw);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [live, effect, video, url]);
  if (!url) return null;
  return (
    <div className="scene" aria-hidden="true">
      {video ? (
        <video
          ref={media}
          src={url}
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
        />
      ) : live && effect ? (
        <canvas ref={media} width="960" height="540" />
      ) : null}
    </div>
  );
}

// Fixed 16:9 coordinates keep the details registered to the WebP at any viewport size.
const width = 960,
  height = 540;
const { sin, cos } = Math;
function glow(ctx, x, y, r, color) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "transparent");
  ctx.fillStyle = gradient;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
// Repeatable locations avoid flicker when a frame is skipped.
const points = Array.from({ length: 152 }, (_, i) => ({
  x: (i * 317.93 + i * i * 11.69) % width,
  y: (i * 181.87 + i * i * 7.41) % height,
  phase: i * 2.39,
  size: 1 + ((i * 7) % 19) / 10,
}));

function paintScene(ctx, effect, t) {
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  if (effect === "aurora") {
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(190 + i * 290 + 80 * sin(t * 0.45 + i), 182 + 38 * sin(t * 0.63 + i));
      ctx.rotate(-0.35 + sin(t * 0.29 + i) * 0.24);
      ctx.scale(1, 0.39);
      glow(ctx, 0, 0, 320, i === 1 ? "#bd70ff85" : "#43ffef91");
      ctx.restore();
    }
  }
  if (effect === "aurora" || effect === "space") {
    for (const { x, y, phase, size } of points) {
      if (effect === "aurora" && y > 185) continue;
      ctx.globalAlpha = 0.48 + 0.47 * sin(t * 1.9 + phase);
      ctx.fillStyle = "#fcf5ff";
      ctx.fillRect(x, y, size * 0.85, size * 0.85);
      if (size > 2.6) glow(ctx, x + 1, y + 1, 8, "#acdaffac");
    }
    const progress = (t % 8) / 1.4;
    if (effect === "space" && progress < 1) {
      ctx.globalAlpha = sin(progress * Math.PI);
      ctx.translate(860 - 585 * progress, 55 + 240 * progress);
      ctx.rotate(-0.39);
      const tail = ctx.createLinearGradient(0, 0, 140, 0);
      tail.addColorStop(0, "white");
      tail.addColorStop(1, "transparent");
      ctx.fillStyle = tail;
      ctx.fillRect(0, 0, 140, 2);
      glow(ctx, 0, 0, 9, "#b4eaff");
    }
  } else if (effect === "rain" || effect === "snow") {
    const snow = effect === "snow";
    for (const { x, y, phase, size } of points) {
      const top = ((y + t * size * (snow ? 21 : 239)) % (height + 40)) - 20;
      const left = x + (snow ? 13 * sin(t + phase) : -top * 0.14 + 35);
      ctx.globalAlpha = (snow ? 0.33 : 0.11) * size;
      if (snow) {
        ctx.fillStyle = "#f2f9ff";
        ctx.fillRect(left, top, size, size);
      } else {
        ctx.strokeStyle = "#b5ebff";
        ctx.lineWidth = 0.46 * size;
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left - size * 1.3, top + size * 9);
        ctx.stroke();
      }
    }
  } else if (effect === "fireflies") {
    for (const { x, y, phase, size } of points.slice(0, 48)) {
      const px = x + 16 * cos(t * 0.46 + phase),
        py = 130 + y * 0.62 + 22 * sin(t * 0.55 + phase);
      ctx.globalAlpha = (0.5 + 0.5 * sin(t * 1.45 + phase)) ** 2;
      glow(ctx, px, py, 8 * size, "#ffd85dd9");
      ctx.fillStyle = "#fffeb2";
      ctx.fillRect(px - 1, py - 1, size, size);
    }
  } else if (effect === "waves") {
    for (const { x, y, phase, size } of points) {
      ctx.globalAlpha = (0.45 + 0.45 * sin(t * 2.4 + phase)) ** 3;
      ctx.fillStyle = "#fff5ae";
      ctx.fillRect(
        270 + x * 0.45 + 12 * sin(t + phase),
        338 + y * 0.32 + 2 * sin(t * 1.2 + phase),
        size * 6,
        1.7,
      );
    }
  } else if (effect === "crt") {
    ctx.globalAlpha = 0.6 + 0.22 * sin(t * 1.6);
    glow(ctx, 485, 187, 132, "#0bffbe48");
    ctx.fillStyle = "#64ffd849";
    ctx.fillRect(370, 114 + ((t * 32) % 151), 235, 3);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = sin(t * 4) > 0 ? "#a6ffee" : "#022b23";
    ctx.fillRect(432, 164, 16, 14);
  } else if (effect === "clouds") {
    ctx.scale(1, 0.28);
    for (let i = 0; i < 4; i++)
      glow(ctx, ((i * 380 + t * 13) % 1520) - 280, 260 + 135 * sin(i * 2), 272, "#fffbe8a1");
  }
  ctx.restore();
}
