import React, { useEffect, useRef } from "react";
import { renderAnchorImagePet, renderProceduralPet } from "../engine/proceduralPetRenderer";
import { SbsAlphaVideoRenderer } from "../engine/sbsVideoRenderer";
import { PetStateMachine } from "../engine/stateMachine";
import { FSMStateSnapshot, PetProfile } from "../types/pet";

interface PetStageCanvasProps {
  pet: PetProfile;
  fsm: PetStateMachine;
  autoIdleBehavior: boolean;
  motionSpeed?: number;
  smoothBlend?: boolean;
  size?: number;
  className?: string;
  onSnapshot?: (snapshot: FSMStateSnapshot) => void;
  onAlphaHitChange?: (isOverOpaquePixel: boolean) => void;
  onClickPet?: () => void;
  onDoubleClickPet?: () => void;
  onContextMenuPet?: (e: React.MouseEvent) => void;
  onMouseDownPet?: (e: React.MouseEvent) => void;
}

export const PetStageCanvas: React.FC<PetStageCanvasProps> = ({
  pet,
  fsm,
  autoIdleBehavior,
  motionSpeed = 1.0,
  smoothBlend = true,
  size = 300,
  className = "",
  onSnapshot,
  onAlphaHitChange,
  onClickPet,
  onDoubleClickPet,
  onContextMenuPet,
  onMouseDownPet,
}) => {
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvasGlRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const animImgRef = useRef<HTMLImageElement | null>(null);
  const activeAnimSrcRef = useRef<string | null>(null);
  const sbsRendererRef = useRef<SbsAlphaVideoRenderer | null>(null);
  const anchorImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const pointerNormRef = useRef<{ x: number; y: number } | null>(null);
  const activeVideoSrcRef = useRef<string | null>(null);
  const lastOpaqueRef = useRef<boolean>(true);
  const loopPhaseRef = useRef<number>(0);
  const lastClipIdRef = useRef<string | null>(null);
  const transitionStartRef = useRef<number>(0);
  const prevFrameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevLiveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Build a stable asset signature so changing opacity/speed/scale NEVER clears or reloads cached images!
  const assetKey = [
    pet.id,
    pet.anchors.sitting ?? "",
    pet.anchors.lying ?? "",
    pet.anchors.sleeping ?? "",
    ...Object.entries(pet.spriteSheets ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}:${v.url}`),
    ...Object.entries(pet.actionImages ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}:${v}`),
    pet.referencePhotos[0] ?? "",
  ].join("|");

  // Preload any generated sprite sheets, anchor or per-action images for fast switching
  useEffect(() => {
    const cache = anchorImgCacheRef.current;
    const bust = Date.now();
    const urls = [
      pet.anchors.sitting,
      pet.anchors.lying,
      pet.anchors.sleeping,
      ...Object.values(pet.spriteSheets ?? {}).map((s) => s.url),
      ...Object.values(pet.actionImages ?? {}),
      pet.referencePhotos[0],
    ].filter((u): u is string => Boolean(u));

    const urlSet = new Set(urls);
    for (const existingKey of Array.from(cache.keys())) {
      if (!urlSet.has(existingKey)) {
        cache.delete(existingKey);
      }
    }

    for (const url of urls) {
      if (!cache.has(url)) {
        const img = new Image();
        if (url.startsWith("http://") || url.startsWith("https://")) {
          img.crossOrigin = "anonymous";
        }
        // Bust WKWebView cache for local asset:// files so re-cutout PNGs reload immediately
        img.src = url.startsWith("asset://")
          ? `${url}${url.includes("?") ? "&" : "?"}t=${bust}`
          : url;
        cache.set(url, img);
      }
    }
  }, [assetKey]);

  useEffect(() => {
    if (!canvasGlRef.current) return;
    const renderer = new SbsAlphaVideoRenderer(canvasGlRef.current);
    sbsRendererRef.current = renderer;
    return () => {
      renderer.dispose();
      sbsRendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastSnapshotEmit = 0;

    const loop = (now: number) => {
      const dt = Math.min(100, now - lastTime);
      lastTime = now;

      const autoActions = pet.isBuiltin
        ? pet.unlockedActions
        : pet.unlockedActions.filter((id) =>
            Boolean(
              pet.animImages?.[id] ||
                pet.spriteSheets?.[id] ||
                pet.actionImages?.[id] ||
                pet.clips[id]
            )
          );
      const speed = Math.max(0.25, Math.min(2.5, motionSpeed));
      fsm.tick(dt * speed, autoIdleBehavior, autoActions, pet.species);
      const snapshot = fsm.getSnapshot();

      if (onSnapshot && now - lastSnapshotEmit > 90) {
        lastSnapshotEmit = now;
        onSnapshot(snapshot);
      }

      const clipId = snapshot.activeStep.clipId;
      const posture = snapshot.activeStep.toPosture;
      const idleFallbackId =
        posture === "sleeping"
          ? "idle_sleep"
          : posture === "lying"
          ? "idle_lie"
          : "idle_sit";

      // Mirror helper (Codex hatch-pet pattern): if drag_left has no dedicated asset,
      // automatically mirror drag_right horizontally per-frame (and vice versa).
      const mirrorPairId =
        clipId === "drag_left"
          ? "drag_right"
          : clipId === "drag_right"
          ? "drag_left"
          : undefined;

      // Priority 1: Exact action transparent animated WebP / GIF (with auto-mirror for drag_left/drag_right)
      const exactAnimUrl =
        pet.animImages?.[clipId] ??
        (pet.clips[clipId]?.endsWith(".webp") || pet.clips[clipId]?.endsWith(".gif")
          ? pet.clips[clipId]
          : undefined);
      const mirroredAnimUrl =
        !exactAnimUrl && mirrorPairId
          ? pet.animImages?.[mirrorPairId] ??
            (pet.clips[mirrorPairId]?.endsWith(".webp") ||
            pet.clips[mirrorPairId]?.endsWith(".gif")
              ? pet.clips[mirrorPairId]
              : undefined)
          : undefined;
      const animUrl =
        exactAnimUrl ??
        mirroredAnimUrl ??
        (snapshot.activeStep.isLoop ? pet.animImages?.[idleFallbackId] : undefined);
      const animShouldMirror = Boolean(!exactAnimUrl && mirroredAnimUrl);

      if (animUrl && animImgRef.current) {
        if (activeAnimSrcRef.current !== animUrl) {
          activeAnimSrcRef.current = animUrl;
          animImgRef.current.src = animUrl;
        }
        animImgRef.current.style.opacity = "1";
        animImgRef.current.style.transform = animShouldMirror ? "scaleX(-1)" : "";
        if (canvasGlRef.current) canvasGlRef.current.style.opacity = "0";
        if (canvas2dRef.current) canvas2dRef.current.style.opacity = "0";
        if (activeVideoSrcRef.current !== null) {
          activeVideoSrcRef.current = null;
          videoRef.current?.pause();
        }
      } else {
        if (animImgRef.current) {
          animImgRef.current.style.opacity = "0";
          animImgRef.current.style.transform = "";
        }
        activeAnimSrcRef.current = null;

        const clipUrl = pet.clips[clipId];
        const useVideo = Boolean(
          clipUrl &&
            !clipUrl.endsWith(".webp") &&
            !clipUrl.endsWith(".gif") &&
            videoRef.current &&
            sbsRendererRef.current
        );

        if (useVideo && videoRef.current && sbsRendererRef.current) {
          if (activeVideoSrcRef.current !== clipUrl) {
            activeVideoSrcRef.current = clipUrl;
            videoRef.current.src = clipUrl;
            videoRef.current.loop = snapshot.activeStep.isLoop;
            videoRef.current.play().catch(() => {});
          }
          if (canvasGlRef.current) canvasGlRef.current.style.opacity = "1";
          if (canvas2dRef.current) canvas2dRef.current.style.opacity = "0";
          sbsRendererRef.current.renderFrame(videoRef.current);
        } else {
          if (activeVideoSrcRef.current !== null) {
            activeVideoSrcRef.current = null;
            videoRef.current?.pause();
          }
          if (canvasGlRef.current) canvasGlRef.current.style.opacity = "0";
          if (canvas2dRef.current) {
            canvas2dRef.current.style.opacity = "1";
            const ctx = canvas2dRef.current.getContext("2d");
            if (ctx) {
              // Priority 2: Exact action transparent multi-frame sprite sheet
              // (with Codex hatch-pet per-frame horizontal mirror fallback for drag_left / drag_right)
              const exactSheetEntry = pet.spriteSheets?.[clipId];
              const mirroredSheetEntry =
                !exactSheetEntry && mirrorPairId ? pet.spriteSheets?.[mirrorPairId] : undefined;
              const sheetEntry =
                exactSheetEntry ??
                mirroredSheetEntry ??
                (snapshot.activeStep.isLoop && !mirrorPairId
                  ? pet.spriteSheets?.[idleFallbackId]
                  : undefined);
              const sheetShouldMirror = Boolean(!exactSheetEntry && mirroredSheetEntry);
              const sheetImg = sheetEntry ? anchorImgCacheRef.current.get(sheetEntry.url) : undefined;

              if (sheetEntry && sheetImg && sheetImg.complete && sheetImg.naturalWidth > 0) {
                const totalFrames = sheetEntry.cols * sheetEntry.rows;
                let exactFrame: number;
                let currIndex: number;
                let nextIndex: number;
                let frac = 0;

                if (snapshot.activeStep.isLoop) {
                  const isCalmIdle =
                    clipId === "idle_sit" || clipId === "idle_lie" || clipId === "idle_sleep";
                  const isDragRun = clipId === "drag_right" || clipId === "drag_left";
                  const baseFps =
                    clipId === "idle_lie" && totalFrames >= 8
                      ? 4.5
                      : isCalmIdle
                      ? 2.6
                      : isDragRun
                      ? 7.5
                      : totalFrames >= 12
                      ? 6.5
                      : totalFrames >= 8
                      ? 6.0
                      : totalFrames <= 4
                      ? 2.8
                      : 3.2;

                  loopPhaseRef.current =
                    (loopPhaseRef.current + (dt / 1000) * baseFps * speed) % totalFrames;
                  exactFrame = loopPhaseRef.current;
                  currIndex = Math.floor(exactFrame) % totalFrames;
                  nextIndex = (currIndex + 1) % totalFrames;
                  frac = exactFrame - Math.floor(exactFrame);
                } else {
                  exactFrame = snapshot.progress * totalFrames;
                  currIndex = Math.min(totalFrames - 1, Math.floor(exactFrame));
                  nextIndex = Math.min(totalFrames - 1, currIndex + 1);
                  frac = currIndex < totalFrames - 1 ? exactFrame - Math.floor(exactFrame) : 0;
                }

                const cellW = sheetImg.naturalWidth / sheetEntry.cols;
                const cellH = sheetImg.naturalHeight / sheetEntry.rows;

                const cw = ctx.canvas.width;
                const ch = ctx.canvas.height;

                // Capture previous action's last rendered canvas for smooth 220ms action-switch crossfade
                if (smoothBlend) {
                  if (lastClipIdRef.current !== null && lastClipIdRef.current !== clipId) {
                    if (prevLiveCanvasRef.current) {
                      if (!prevFrameCanvasRef.current) {
                        prevFrameCanvasRef.current = document.createElement("canvas");
                      }
                      prevFrameCanvasRef.current.width = cw;
                      prevFrameCanvasRef.current.height = ch;
                      const pctx = prevFrameCanvasRef.current.getContext("2d");
                      if (pctx) {
                        pctx.clearRect(0, 0, cw, ch);
                        pctx.drawImage(prevLiveCanvasRef.current, 0, 0, cw, ch);
                      }
                      transitionStartRef.current = now;
                    }
                  }
                  lastClipIdRef.current = clipId;
                } else {
                  lastClipIdRef.current = clipId;
                  transitionStartRef.current = 0;
                }

                ctx.clearRect(0, 0, cw, ch);

                ctx.save();
                ctx.fillStyle = "rgba(28, 25, 23, 0.16)";
                ctx.beginPath();
                ctx.ellipse(cw / 2, ch * 0.86, cw * 0.21, ch * 0.04, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();

                // Horizontal lying/sleeping poses span full cell width, so draw slightly smaller
                // than upright sitting poses so the character's head & body size stays consistent!
                const isHorizontalPose =
                  clipId === "idle_lie" ||
                  clipId === "idle_sleep" ||
                  clipId === "drawing" ||
                  clipId === "chin_rest" ||
                  clipId === "knead";
                const maxDim = cw * (isHorizontalPose ? 0.68 : 0.78);
                const aspect = cellW / Math.max(1, cellH);
                const drawW = aspect >= 1 ? maxDim : maxDim * aspect;
                const drawH = aspect >= 1 ? maxDim / aspect : maxDim;
                const dx = (cw - drawW) / 2;
                const dy = ch * 0.88 - drawH;

                const drawCell = (idx: number, alpha: number) => {
                  if (alpha <= 0.005) return;
                  const c = idx % sheetEntry.cols;
                  const r = Math.floor(idx / sheetEntry.cols);
                  ctx.save();
                  ctx.globalAlpha = alpha;
                  if (sheetShouldMirror) {
                    ctx.translate(cw, 0);
                    ctx.scale(-1, 1);
                  }
                  ctx.drawImage(sheetImg, c * cellW, r * cellH, cellW, cellH, dx, dy, drawW, drawH);
                  ctx.restore();
                };

                const transElapsed = now - transitionStartRef.current;
                const inActionFade =
                  smoothBlend &&
                  transitionStartRef.current > 0 &&
                  transElapsed < 220 &&
                  prevFrameCanvasRef.current;
                const actionProgress = inActionFade ? Math.min(1, transElapsed / 220) : 1;
                // Zero-flicker Porter-Duff crossfade: at least one layer is always at alpha = 1.0
                // so overlapping opaque pixels stay strictly at 100% opacity with zero dip/flicker!
                const prevActionAlpha = inActionFade
                  ? Math.min(1, (1 - actionProgress) * 2)
                  : 0;
                const newActionAlpha = inActionFade
                  ? Math.min(1, actionProgress * 2)
                  : 1;

                if (inActionFade && prevFrameCanvasRef.current && prevActionAlpha > 0.005) {
                  ctx.save();
                  ctx.globalAlpha = prevActionAlpha;
                  ctx.drawImage(prevFrameCanvasRef.current, 0, 0, cw, ch);
                  ctx.restore();
                }

                if (smoothBlend && currIndex !== nextIndex && frac > 0.35) {
                  // Zero-flicker 60fps crossfade over the last 65% of each frame slot:
                  // First half: curr=1.0, next fades 0->1; Second half: next=1.0, curr fades 1->0.
                  // Combined overlapping opacity is mathematically 1.000 at every instant!
                  const t = (frac - 0.35) / 0.65;
                  const smoothT = t * t * (3 - 2 * t);
                  const currA = Math.min(1, (1 - smoothT) * 2) * newActionAlpha;
                  const nextA = Math.min(1, smoothT * 2) * newActionAlpha;
                  drawCell(currIndex, currA);
                  drawCell(nextIndex, nextA);
                } else {
                  drawCell(currIndex, newActionAlpha);
                }

                // Keep a lightweight snapshot of the live frame for next action-switch crossfade
                if (smoothBlend) {
                  if (!prevLiveCanvasRef.current) {
                    prevLiveCanvasRef.current = document.createElement("canvas");
                  }
                  if (
                    prevLiveCanvasRef.current.width !== cw ||
                    prevLiveCanvasRef.current.height !== ch
                  ) {
                    prevLiveCanvasRef.current.width = cw;
                    prevLiveCanvasRef.current.height = ch;
                  }
                  const lctx = prevLiveCanvasRef.current.getContext("2d");
                  if (lctx) {
                    lctx.clearRect(0, 0, cw, ch);
                    lctx.drawImage(ctx.canvas, 0, 0);
                  }
                }
              } else if (
                (clipId === "dangle" || clipId === "drag_left" || clipId === "drag_right") &&
                pet.spriteSheets?.idle_sit
              ) {
                // Keep exact same sprite scale & framing as idle_sit during drag (zero size pop on drag/release!)
                const idleSheet = pet.spriteSheets.idle_sit;
                const idleImg = anchorImgCacheRef.current.get(idleSheet.url);
                if (idleImg && idleImg.complete && idleImg.naturalWidth > 0) {
                  const cellW = idleImg.naturalWidth / idleSheet.cols;
                  const cellH = idleImg.naturalHeight / idleSheet.rows;
                  const cw = ctx.canvas.width;
                  const ch = ctx.canvas.height;
                  ctx.clearRect(0, 0, cw, ch);

                  const t = now / 1000;
                  const dir = clipId === "drag_right" ? 1 : clipId === "drag_left" ? -1 : 0;
                  const rot =
                    dir === 0
                      ? Math.sin(t * 5) * 0.12
                      : dir * 0.15 + Math.sin(t * 8.5) * 0.04;
                  const bounce =
                    dir === 0 ? 8 : 6 + Math.abs(Math.sin(t * 8.5)) * 7;

                  ctx.save();
                  ctx.fillStyle = "rgba(28, 25, 23, 0.14)";
                  ctx.beginPath();
                  ctx.ellipse(cw / 2, ch * 0.86, cw * 0.19, ch * 0.036, 0, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.restore();

                  const maxDim = cw * 0.78;
                  const aspect = cellW / Math.max(1, cellH);
                  const drawW = aspect >= 1 ? maxDim : maxDim * aspect;
                  const drawH = aspect >= 1 ? maxDim / aspect : maxDim;

                  ctx.save();
                  ctx.translate(cw / 2 + dir * 4, ch * 0.88 - bounce);
                  ctx.rotate(rot);
                  if (clipId === "drag_left") {
                    ctx.scale(-1, 1);
                  }
                  ctx.drawImage(idleImg, 0, 0, cellW, cellH, -drawW / 2, -drawH, drawW, drawH);
                  ctx.restore();
                } else {
                  renderProceduralPet(ctx, pet, snapshot, now / 1000, pointerNormRef.current);
                }
              } else {
                const exactActionImg = pet.actionImages?.[clipId];
                const mirroredActionImg =
                  !exactActionImg && mirrorPairId ? pet.actionImages?.[mirrorPairId] : undefined;
                const actionImgUrl = exactActionImg ?? mirroredActionImg;
                const anchorUrl =
                  actionImgUrl ??
                  pet.anchors[posture] ??
                  pet.anchors.sitting ??
                  (!pet.isBuiltin ? pet.referencePhotos[0] : undefined);
                const loadedImg = anchorUrl ? anchorImgCacheRef.current.get(anchorUrl) : undefined;

                if (loadedImg && loadedImg.complete && loadedImg.naturalWidth > 0) {
                  renderAnchorImagePet(ctx, loadedImg, snapshot, now / 1000);
                } else {
                  renderProceduralPet(ctx, pet, snapshot, now / 1000, pointerNormRef.current);
                }
              }
            }
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [pet, fsm, autoIdleBehavior, motionSpeed, smoothBlend, onSnapshot]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    pointerNormRef.current = { x: nx, y: ny };

    if (onAlphaHitChange) {
      let isOpaque = false;
      if (activeVideoSrcRef.current && sbsRendererRef.current) {
        isOpaque = sbsRendererRef.current.hitTestAlpha(nx, ny);
      } else if (canvas2dRef.current) {
        const ctx = canvas2dRef.current.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          const px = Math.floor(nx * canvas2dRef.current.width);
          const py = Math.floor(ny * canvas2dRef.current.height);
          const data = ctx.getImageData(px, py, 1, 1).data;
          isOpaque = data[3] > 20;
        }
      }
      if (isOpaque !== lastOpaqueRef.current) {
        lastOpaqueRef.current = isOpaque;
        onAlphaHitChange(isOpaque);
      }
    }
  };

  const handleMouseLeave = () => {
    pointerNormRef.current = null;
  };

  return (
    <div
      className={`relative select-none ${className}`}
      style={{ width: size, height: size }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onMouseDown={onMouseDownPet}
      onClick={onClickPet}
      onDoubleClick={onDoubleClickPet}
      onContextMenu={onContextMenuPet}
    >
      <video
        ref={videoRef}
        muted
        playsInline
        crossOrigin="anonymous"
        className="hidden"
      />
      <img
        ref={animImgRef}
        alt={pet.name}
        className="absolute inset-0 w-full h-full object-contain pointer-events-none opacity-0 drop-shadow-sm"
      />
      <canvas
        ref={canvas2dRef}
        width={640}
        height={640}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />
      <canvas
        ref={canvasGlRef}
        width={480}
        height={480}
        className="absolute inset-0 w-full h-full pointer-events-none opacity-0"
      />
    </div>
  );
};
