import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EyeOff, Hand, Heart, Moon, Pin, Sparkles } from "lucide-react";
import { PetStageCanvas } from "../components/PetStageCanvas";
import { ACTION_MAP, getActionsForSpecies, PetStateMachine } from "../engine/stateMachine";
import {
  hidePetWindow,
  isTauriRuntime,
  openStudioWindow,
  resizePetWindow,
  setPetAlwaysOnTop,
  setPetClickThrough,
  showPetContextMenu,
  startWindowDrag,
  subscribeEvent,
} from "../services/tauriBridge";
import { loadPersistedState, PersistedState, persistState } from "../store/petStore";
import { FSMStateSnapshot, PetActionId } from "../types/pet";

const QUICK_BUBBLES: Partial<Record<PetActionId, string[]>> = {
  wave: ["嗨！工作辛苦啦~", "看我看我！", "打个招呼~"],
  head_pat: ["嘿嘿~好舒服", "再摸一下嘛♥", "贴贴！"],
  eat: ["咔哧咔哧~真香！", "小零食万岁！"],
  typing: ["陪你一起工作！", "键盘敲起来~"],
  gaming: ["休息五分钟吧！", "看我搓大招！"],
  stretch: ["你也起来伸个懒腰吧~", "舒展一下！"],
  idle_sleep: ["zzZ…先眯一会儿", "好困呀…"],
};

export const DesktopPetView: React.FC = () => {
  const [state, setState] = useState<PersistedState | null>(null);
  const [snapshot, setSnapshot] = useState<FSMStateSnapshot | null>(null);
  const [hovered, setHovered] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const fsmRef = useRef<PetStateMachine>(new PetStateMachine("sitting"));
  const stateRef = useRef<PersistedState | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const didDragRef = useRef<boolean>(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    document.body.classList.remove("studio-mode");
    loadPersistedState().then((loaded) => {
      setState(loaded);
      setPetAlwaysOnTop(loaded.settings.alwaysOnTop);
      setPetClickThrough(false);
      resizePetWindow(loaded.settings.petScale);
    });
  }, []);

  const activePet = useMemo(() => {
    if (!state) return null;
    return state.pets.find((p) => p.id === state.settings.activePetId) ?? state.pets[0];
  }, [state]);

  const triggerWithBubble = useCallback(
    (actionId: PetActionId) => {
      let bubble: string | undefined;
      if (actionId === "wave" && activePet?.customBubbles?.length) {
        bubble =
          activePet.customBubbles[
            Math.floor(Math.random() * activePet.customBubbles.length)
          ];
      } else {
        const lines = QUICK_BUBBLES[actionId];
        bubble = lines ? lines[Math.floor(Math.random() * lines.length)] : undefined;
      }
      fsmRef.current.triggerAction(actionId, bubble);
    },
    [activePet]
  );

  // Listen to cross-window events from Studio, Native Context Menu, System Tray, or OS Drag Direction
  useEffect(() => {
    let cancelled = false;
    const unsubs: Array<() => void> = [];
    const register = (promise: Promise<() => void>) => {
      promise.then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unsubs.push(fn);
        }
      });
    };

    register(
      subscribeEvent<PersistedState>("minijo:state-updated", (next) => {
        setState(next);
        setPetAlwaysOnTop(next.settings.alwaysOnTop);
        setPetClickThrough(false);
        resizePetWindow(next.settings.petScale);
      })
    );

    register(
      subscribeEvent<{ dir: "left" | "right" | "up"; dx: number; dy?: number }>(
        "minijo:drag-move",
        (payload) => {
          if (!payload?.dir) return;
          const targetAction: PetActionId =
            payload.dir === "up"
              ? "dangle"
              : payload.dir === "right"
              ? "drag_right"
              : "drag_left";
          fsmRef.current.triggerAction(targetAction, undefined, true, true);
        }
      )
    );

    register(
      subscribeEvent("minijo:drag-end", () => {
        const current = fsmRef.current.getSnapshot().activeStep.clipId;
        if (current === "drag_left" || current === "drag_right" || current === "dangle") {
          fsmRef.current.resumeLongAction();
        }
      })
    );

    register(
      subscribeEvent<{ action?: PetActionId; bubble?: string; immediate?: boolean }>(
        "minijo:command",
        (cmd) => {
          if (cmd?.action && ACTION_MAP[cmd.action]) {
            fsmRef.current.triggerAction(cmd.action, cmd.bubble, Boolean(cmd.immediate));
          } else if (cmd?.bubble) {
            fsmRef.current.say(cmd.bubble, 4000);
          }
        }
      )
    );

    register(
      subscribeEvent<{
        type: "select_pet" | "set_scale" | "toggle";
        petId?: string;
        scale?: number;
        key?: "flip_x" | "always_on_top" | "click_through" | "auto_idle";
      }>("minijo:menu-action", (payload) => {
        const prev = stateRef.current;
        if (!prev) return;
        const nextSettings = { ...prev.settings };
        if (payload.type === "select_pet" && payload.petId) {
          nextSettings.activePetId = payload.petId;
        } else if (payload.type === "set_scale" && typeof payload.scale === "number") {
          nextSettings.petScale = payload.scale;
          resizePetWindow(payload.scale);
        } else if (payload.type === "toggle" && payload.key) {
          if (payload.key === "flip_x") {
            nextSettings.flipX = !nextSettings.flipX;
          } else if (payload.key === "always_on_top") {
            nextSettings.alwaysOnTop = !nextSettings.alwaysOnTop;
            setPetAlwaysOnTop(nextSettings.alwaysOnTop);
          } else if (payload.key === "auto_idle") {
            nextSettings.autoIdleBehavior = !nextSettings.autoIdleBehavior;
          }
        }
        const next = { ...prev, settings: nextSettings };
        stateRef.current = next;
        setState(next);
        void persistState(next);
      })
    );

    return () => {
      cancelled = true;
      for (const fn of unsubs) fn();
    };
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu]);

  if (!state || !activePet) return null;

  const petSize = Math.round(186 * state.settings.petScale);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setContextMenu(null);
    didDragRef.current = false;
    const startX = e.clientX;
    const startY = e.clientY;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.hypot(dx, dy) > 3) {
        didDragRef.current = true;
        cleanup();
        const initialDragAction: PetActionId =
          Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "drag_right" : "drag_left") : "dangle";
        fsmRef.current.triggerAction(
          initialDragAction,
          initialDragAction === "dangle" ? "哎呀被拎起来啦~" : "咻——出发！",
          true,
          true
        );
        startWindowDrag();
      }
    };
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
  };

  const handleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = window.setTimeout(() => {
      triggerWithBubble("wave");
    }, 210);
  };

  const handleDoubleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    triggerWithBubble("head_pat");
  };

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-end pb-0.5 select-none">
      {/* Dedicated non-overlapping speech bubble slot right above the character */}
      <div className="h-9 flex items-end justify-center pb-1 pointer-events-none z-20 shrink-0">
        {snapshot?.lastBubble && (
          <div className="relative px-2.5 py-1 rounded-2xl bg-white/95 text-stone-800 text-[11px] font-medium shadow-md border border-orange-200/90 whitespace-nowrap max-w-[205px] truncate">
            {snapshot.lastBubble}
            <span className="absolute left-1/2 -translate-x-1/2 -bottom-1 w-2 h-2 bg-white/95 border-r border-b border-orange-200/90 rotate-45" />
          </div>
        )}
      </div>

      {/* Pet Container */}
      <div
        className="relative shrink-0 transition-opacity duration-150"
        style={{
          width: petSize,
          height: petSize,
          opacity: state.settings.petOpacity ?? 1,
        }}
      >
        <div
          style={{
            transform: state.settings.flipX ? "scaleX(-1)" : undefined,
          }}
        >
          <PetStageCanvas
            pet={activePet}
            fsm={fsmRef.current}
            autoIdleBehavior={state.settings.autoIdleBehavior}
            motionSpeed={state.settings.motionSpeed ?? 1}
            smoothBlend={state.settings.smoothBlend ?? true}
            size={petSize}
            className="cursor-grab active:cursor-grabbing"
            onSnapshot={setSnapshot}
            onMouseDownPet={handleMouseDown}
            onClickPet={handleClick}
            onDoubleClickPet={handleDoubleClick}
            onContextMenuPet={async (e) => {
              e.preventDefault();
              if (isTauriRuntime()) {
                const speciesActions = getActionsForSpecies(activePet.species).map((a) => a.id);
                const hasAsset = (id: PetActionId) =>
                  Boolean(
                    activePet.animImages?.[id] ||
                      activePet.spriteSheets?.[id] ||
                      activePet.actionImages?.[id] ||
                      activePet.clips[id]
                  );
                const availableActions = activePet.isBuiltin
                  ? speciesActions
                  : Array.from(
                      new Set([
                        "idle_sit",
                        ...speciesActions.filter((id) => {
                          if (hasAsset(id)) return true;
                          // Auto-mirror support: if either drag_left or drag_right is generated, both work!
                          if (id === "drag_left" && hasAsset("drag_right")) return true;
                          if (id === "drag_right" && hasAsset("drag_left")) return true;
                          return false;
                        }),
                      ])
                    );
                const opened = await showPetContextMenu({
                  active_pet_id: activePet.id,
                  active_species: activePet.species,
                  available_actions: availableActions,
                  pets: state.pets.map((p) => ({ id: p.id, name: p.name })),
                  scale: state.settings.petScale,
                  flip_x: Boolean(state.settings.flipX),
                  always_on_top: state.settings.alwaysOnTop,
                  click_through: state.settings.clickThrough,
                  auto_idle: state.settings.autoIdleBehavior,
                });
                if (opened) return;
              }
              setContextMenu({
                x: Math.min(e.clientX, window.innerWidth - 155),
                y: Math.min(e.clientY, window.innerHeight - 225),
              });
            }}
          />
        </div>
      </div>

      {/* Fallback Context Menu for Browser Preview Mode */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-36 rounded-xl bg-stone-900/95 backdrop-blur-md text-stone-100 text-xs shadow-2xl border border-white/10 py-1.5 overflow-hidden"
        >
          <div className="px-3 py-1 text-[10px] text-orange-300 font-semibold flex items-center justify-between border-b border-white/10 mb-1">
            <span>{activePet.name}</span>
            <span>{snapshot?.activeStep.label}</span>
          </div>
          <button
            onClick={() => triggerWithBubble("wave")}
            className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2"
          >
            <Hand className="w-3.5 h-3.5 text-amber-300" /> 挥爪打招呼
          </button>
          <button
            onClick={() => triggerWithBubble("head_pat")}
            className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2"
          >
            <Heart className="w-3.5 h-3.5 text-rose-400" /> 摸摸头
          </button>
          <button
            onClick={() => triggerWithBubble("idle_lie")}
            className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2"
          >
            <Sparkles className="w-3.5 h-3.5 text-orange-300" /> 趴下休息
          </button>
          <button
            onClick={() => triggerWithBubble("idle_sleep")}
            className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2"
          >
            <Moon className="w-3.5 h-3.5 text-indigo-300" /> 蜷缩打盹
          </button>
          <div className="my-1 border-t border-white/10" />
          <button
            onClick={() => openStudioWindow()}
            className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2 text-orange-300"
          >
            <Pin className="w-3.5 h-3.5" /> 打开工坊与设置
          </button>
          <button
            onClick={() => {
              setContextMenu(null);
              hidePetWindow();
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-white/10 flex items-center gap-2 text-stone-400 hover:text-rose-300"
          >
            <EyeOff className="w-3.5 h-3.5" /> 隐藏这个宠物
          </button>
        </div>
      )}
    </div>
  );
};
