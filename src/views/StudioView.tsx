import React, { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Bot,
  Camera,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  HardDrive,
  Heart,
  Keyboard,
  Play,
  Plus,
  QrCode,
  Settings,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { PetStageCanvas } from "../components/PetStageCanvas";
import {
  ACTION_MAP,
  buildExternalVideoPrompt,
  buildSpriteSheetPrompt,
  getActionDescription,
  getActionDisplayName,
  getActionPromptForSpecies,
  getActionSpriteLayout,
  getActionsForSpecies,
  getFeaturedActionsForSpecies,
  PetStateMachine,
} from "../engine/stateMachine";
import { GenerationProgress } from "../services/geminiPipeline";
import { analyzePetWithLocalAi } from "../services/localAiBridge";
import {
  broadcastEvent,
  convertVideoToTransparentAnim,
  cutoutUploadedPhoto,
  detectLocalAiProviders,
  exportPetToZip,
  generatePetActionImageWithAgy,
  generatePetAnchorsWithAgy,
  getCacheDir,
  hatchSpriteSheetWithAgy,
  importPetFromZip,
  isPetWindowVisible,
  isTauriRuntime,
  LocalAiProviderInfo,
  openCacheDir,
  resizePetWindow,
  restorePrevSpriteSheet,
  savePetAsset,
  setPetAlwaysOnTop,
  setPetClickThrough,
  startMobileUploadServer,
  stopMobileUploadServer,
  subscribeEvent,
  togglePetWindow,
} from "../services/tauriBridge";
import {
  ALL_ACTION_IDS,
  loadPersistedState,
  PersistedState,
  persistState,
  removePet,
} from "../store/petStore";
import {
  FSMStateSnapshot,
  PetActionId,
  PetProfile,
  PetSpecies,
  RenderStyle,
} from "../types/pet";

type StudioTab = "playground" | "workshop" | "actions" | "settings";
type ActionCategoryFilter = "all" | "interact" | "cozy" | "play" | "base";

export const StudioView: React.FC = () => {
  const [state, setState] = useState<PersistedState | null>(null);
  const [tab, setTab] = useState<StudioTab>("playground");
  const [actionFilter, setActionFilter] = useState<ActionCategoryFilter>("all");
  const [genStatusFilter, setGenStatusFilter] = useState<"all" | "generated" | "ungenerated">("all");
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<FSMStateSnapshot | null>(null);
  const [cacheDir, setCacheDir] = useState<string>("");
  const [petVisible, setPetVisible] = useState<boolean>(true);
  const [localProviders, setLocalProviders] = useState<LocalAiProviderInfo[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Workshop form state
  const [newName, setNewName] = useState("");
  const [newSpecies, setNewSpecies] = useState<PetSpecies>("cat");
  const [newStyle, setNewStyle] = useState<RenderStyle>("realistic");
  const [newBreed, setNewBreed] = useState("");
  const [newPersonality, setNewPersonality] = useState("");
  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
  const [selectedActionIds, setSelectedActionIds] = useState<PetActionId[]>([]);
  const [genProgress, setGenProgress] = useState<GenerationProgress | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatingClipId, setGeneratingClipId] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState<boolean>(false);
  const [restorableActionIds, setRestorableActionIds] = useState<Record<string, boolean>>({});
  const [batchConfirmState, setBatchConfirmState] = useState<{
    newActions: PetActionId[];
    regenActions: PetActionId[];
  } | null>(null);

  // Mobile QR upload state
  const [qrModalOpen, setQrModalOpen] = useState<boolean>(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrServerUrl, setQrServerUrl] = useState<string>("");
  const [qrError, setQrError] = useState<string | null>(null);

  const cancelBatchRef = useRef<boolean>(false);
  const fsmRef = useRef<PetStateMachine>(new PetStateMachine("sitting"));
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaImportInputRef = useRef<HTMLInputElement | null>(null);
  const mediaImportActionRef = useRef<PetActionId | null>(null);

  useEffect(() => {
    document.body.classList.add("studio-mode");
    loadPersistedState().then(setState);
    getCacheDir().then(setCacheDir);
    isPetWindowVisible().then(setPetVisible);
    detectLocalAiProviders().then((list) => {
      setLocalProviders(list);
      const firstAvail = list.find((p) => p.available);
      if (firstAvail) {
        setState((prev) => {
          if (!prev) return prev;
          const currentAvail = list.some(
            (p) => p.id === prev.settings.localAiProvider && p.available
          );
          if (currentAvail) return prev;
          return {
            ...prev,
            settings: { ...prev.settings, localAiProvider: firstAvail.id },
          };
        });
      }
    });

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
      })
    );
    register(
      subscribeEvent<{ visible: boolean }>("minijo:pet-visibility", (payload) => {
        if (typeof payload?.visible === "boolean") {
          setPetVisible(payload.visible);
        }
      })
    );
    register(
      subscribeEvent<string[]>("minijo:mobile-photos", (photos) => {
        if (!Array.isArray(photos) || photos.length === 0) return;
        setUploadedPhotos((prev) => [...prev, ...photos].slice(0, 5));
        setTab("workshop");
        setQrModalOpen(false);
        stopMobileUploadServer();
        showToast(`已从手机收到 ${photos.length} 张照片！`);
      })
    );
    register(
      subscribeEvent<GenerationProgress>("minijo:gen-progress", (p) => {
        if (p?.stage) setGenProgress(p);
      })
    );
    register(
      subscribeEvent<{ actionId: string; elapsedSec: number }>(
        "minijo:action-tick",
        (tick) => {
          setGenProgress((prev) =>
            prev
              ? {
                  ...prev,
                  detail: `${prev.detail.split("（已耗时")[0]}（已耗时 ${tick.elapsedSec}s）`,
                }
              : prev
          );
        }
      )
    );
    return () => {
      cancelled = true;
      for (const fn of unsubs) fn();
      stopMobileUploadServer();
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3400);
  };

  const updateAndSave = async (updater: (prev: PersistedState) => PersistedState) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      persistState(next);
      return next;
    });
  };

  const activePet = useMemo(() => {
    if (!state) return null;
    return state.pets.find((p) => p.id === state.settings.activePetId) ?? state.pets[0];
  }, [state]);

  const activeLocalProvider = useMemo(() => {
    if (!state) return null;
    return (
      localProviders.find(
        (p) => p.id === state.settings.localAiProvider && p.available
      ) ?? localProviders.find((p) => p.available) ?? null
    );
  }, [state, localProviders]);

  const hatchEngine = useMemo<"codex" | "agy" | null>(() => {
    const selected = state?.settings.localAiProvider;
    const codexOk = localProviders.some((p) => p.id === "codex" && p.available);
    const agyOk = localProviders.some((p) => p.id === "agy" && p.available);
    if (selected === "codex" && codexOk) return "codex";
    if (selected === "agy" && agyOk) return "agy";
    if (codexOk) return "codex";
    if (agyOk) return "agy";
    return null;
  }, [state?.settings.localAiProvider, localProviders]);

  const hasAgy = Boolean(hatchEngine);

  const activeSpeciesActions = useMemo(
    () => (activePet ? getActionsForSpecies(activePet.species) : []),
    [activePet]
  );

  // Clear checked actions when switching pets so the Actions tab always starts clean
  useEffect(() => {
    if (!activePet) return;
    setSelectedActionIds([]);
  }, [activePet?.id]);

  const workshopSpeciesActions = useMemo(
    () => getActionsForSpecies(newSpecies),
    [newSpecies]
  );

  const categoryLabels = useMemo<Record<ActionCategoryFilter, string>>(() => {
    const count = (cat: "interact" | "cozy" | "play" | "base") =>
      activeSpeciesActions.filter((a) => a.category === cat).length;
    return {
      all: `全部 (${activeSpeciesActions.length})`,
      interact: `亲密互动 (${count("interact")})`,
      cozy: `日常治愈 (${count("cozy")})`,
      play: `办公玩耍 (${count("play")})`,
      base: `基础姿势 (${count("base")})`,
    };
  }, [activeSpeciesActions]);

  const hasDirectActionAsset = (pet: PetProfile, actionId: PetActionId): boolean =>
    Boolean(
      pet.animImages?.[actionId] ||
        pet.spriteSheets?.[actionId] ||
        pet.clips[actionId] ||
        pet.actionImages?.[actionId]
    );

  const hasActionAsset = (pet: PetProfile, actionId: PetActionId): boolean => {
    if (hasDirectActionAsset(pet, actionId)) return true;
    // Auto-mirror pair: generating drag_right also enables drag_left (and vice versa)
    if (actionId === "drag_left") return hasDirectActionAsset(pet, "drag_right");
    if (actionId === "drag_right") return hasDirectActionAsset(pet, "drag_left");
    return false;
  };

  const filteredActions = useMemo(() => {
    let list =
      actionFilter === "all"
        ? activeSpeciesActions
        : activeSpeciesActions.filter((a) => a.category === actionFilter);
    if (activePet && !activePet.isBuiltin && genStatusFilter !== "all") {
      list = list.filter((a) =>
        genStatusFilter === "generated"
          ? hasActionAsset(activePet, a.id)
          : !hasActionAsset(activePet, a.id)
      );
    }
    return list;
  }, [actionFilter, activeSpeciesActions, activePet, genStatusFilter]);

  const handleCopyVideoPrompt = async (actionId: PetActionId) => {
    if (!activePet) return;
    const prompt = buildExternalVideoPrompt({
      actionId,
      species: activePet.species,
      style: activePet.style ?? "realistic",
      petName: activePet.name,
      breed: activePet.breed,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPromptId(actionId);
      window.setTimeout(() => setCopiedPromptId((cur) => (cur === actionId ? null : cur)), 2200);
      showToast("已复制绿幕视频 Prompt！去可灵/即梦/海螺等生成后，点「导入视频/GIF」即可自动转透明动图");
    } catch {
      showToast("复制失败，请检查剪贴板权限");
    }
  };

  if (!state || !activePet) {
    return (
      <div className="w-full h-screen flex items-center justify-center text-stone-500 text-sm">
        正在加载 jo仔…
      </div>
    );
  }

  const generatedCount = activeSpeciesActions.filter((a) =>
    hasActionAsset(activePet, a.id)
  ).length;

  const triggerPreviewAndDesktop = (actionId: PetActionId) => {
    const action = ACTION_MAP[actionId];
    const displayName = getActionDisplayName(action, activePet.species);
    const isCustom = !activePet.isBuiltin;
    fsmRef.current.triggerAction(actionId, `${displayName}！`, isCustom);
    broadcastEvent("minijo:command", {
      action: actionId,
      bubble: `${displayName}！`,
      immediate: isCustom,
    });
  };

  const handleOpenQrUpload = async () => {
    setQrError(null);
    setQrModalOpen(true);
    try {
      const info = await startMobileUploadServer();
      setQrServerUrl(info.url);
      const dataUrl = await QRCode.toDataURL(info.url, {
        width: 220,
        margin: 2,
        color: { dark: "#1c1917", light: "#ffffff" },
      });
      setQrDataUrl(dataUrl);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCloseQrUpload = () => {
    setQrModalOpen(false);
    stopMobileUploadServer();
  };

  const handlePhotoUpload = (files: FileList | null) => {
    if (!files) return;
    const remaining = Math.max(0, 5 - uploadedPhotos.length);
    Array.from(files)
      .slice(0, remaining)
      .forEach((file) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            setUploadedPhotos((prev) => [...prev, reader.result as string].slice(0, 5));
          }
        };
        reader.readAsDataURL(file);
      });
  };

  const toggleSelectedAction = (id: PetActionId) => {
    setSelectedActionIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  /**
   * Batch generates the user-selected actions for a custom pet using either:
   * - Local `agy` (Nano Banana) transparent PNG illustrations (no API key required)
   * - Gemini API (`gemini-omni-1.2-flash` + local `ffmpeg` SBS alpha MP4 videos)
   * Saves progress after every single action so it supports stopping & resuming cleanly.
   */
  const handleImportActionMedia = async (files: FileList | null) => {
    const file = files?.[0];
    const actionId = mediaImportActionRef.current;
    if (!file || !actionId) return;
    mediaImportActionRef.current = null;
    if (mediaImportInputRef.current) mediaImportInputRef.current.value = "";

    const displayName = getActionDisplayName(ACTION_MAP[actionId], activePet.species);
    setGeneratingClipId(actionId);
    setGenProgress({
      stage: `正在导入「${displayName}」动图/视频`,
      percent: 40,
      detail: `正在处理 ${file.name}…`,
    });

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const lowerName = file.name.toLowerCase();
      let finalUrl = dataUrl;

      if (lowerName.endsWith(".gif") || lowerName.endsWith(".webp")) {
        const ext = lowerName.endsWith(".gif") ? "gif" : "webp";
        const saved = await savePetAsset(activePet.id, `anim_${actionId}.${ext}`, dataUrl);
        finalUrl = isTauriRuntime() ? saved.assetUrl : dataUrl;
      } else {
        // Video file (MP4 / MOV / WebM) -> save & convert to transparent animated WebP via ffmpeg
        const ext = lowerName.endsWith(".mov")
          ? "mov"
          : lowerName.endsWith(".webm")
          ? "webm"
          : "mp4";
        const rawFilename = `import_${actionId}.${ext}`;
        await savePetAsset(activePet.id, rawFilename, dataUrl);
        setGenProgress({
          stage: `正在将视频转为透明动图`,
          percent: 75,
          detail: "正在调用本地 ffmpeg 自动抠绿幕并转成全彩透明动态 WebP…",
        });
        const converted = await convertVideoToTransparentAnim({
          petId: activePet.id,
          actionId,
          inputFilename: rawFilename,
          chromaColor: "0x00FF00",
          format: "webp",
        });
        finalUrl = converted.assetUrl;
      }

      await updateAndSave((prev) => ({
        ...prev,
        pets: prev.pets.map((p) =>
          p.id === activePet.id
            ? {
                ...p,
                animImages: { ...(p.animImages ?? {}), [actionId]: finalUrl },
                offlineReady: true,
              }
            : p
        ),
      }));
      showToast(`动作「${displayName}」透明动图已导入并离线缓存！`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "导入视频/动图失败");
    } finally {
      setGeneratingClipId(null);
      setGenProgress(null);
    }
  };

  const runBatchGenerateActions = async (
    pet: PetProfile,
    engine: "hatch" | "agy",
    targetActionIds: PetActionId[],
    preSavedRefPaths?: string[],
    overwriteExisting = false
  ) => {
    cancelBatchRef.current = false;
    setBatchRunning(true);
    setGenError(null);

    try {
      let refPaths = preSavedRefPaths ?? [];
      if (refPaths.length === 0) {
        for (let i = 0; i < Math.min(5, pet.referencePhotos.length); i++) {
          const saved = await savePetAsset(pet.id, `ref_${i}.png`, pet.referencePhotos[i]);
          refPaths.push(saved.path);
        }
      }

      const todo = targetActionIds
        .map((id) => ACTION_MAP[id])
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .filter((a) => a.species.includes(pet.species))
        .filter((a) =>
          overwriteExisting
            ? true
            : engine === "hatch"
            ? !pet.spriteSheets?.[a.id]
            : !pet.actionImages?.[a.id]
        );

      if (todo.length === 0) {
        showToast("所选动作均已生成完毕！");
        return;
      }

      const total = todo.length;
      let done = 0;
      for (const action of todo) {
        if (cancelBatchRef.current) {
          showToast(`已暂停批量生成（本次已完成 ${done}/${total}，已自动缓存）`);
          break;
        }
        const displayName = getActionDisplayName(action, pet.species);
        const layout = getActionSpriteLayout(action.id);
        setGeneratingClipId(action.id);
        setGenProgress({
          stage: `正在为「${pet.name}」生成动作 (${done + 1}/${total})：${displayName}`,
          percent: Math.round(((done + 0.3) / total) * 100),
          detail:
            engine === "hatch"
              ? `正在 Hatch 孵化「${displayName}」${layout.frames} 帧 (${layout.cols}×${layout.rows}) 精灵表 + Apple Vision 发丝级透明抠图…`
              : `本机 agy (Nano Banana) 正在绘制「${displayName}」透明立绘…`,
        });

        try {
          if (engine === "hatch") {
            const prompt = buildSpriteSheetPrompt({
              actionId: action.id,
              species: pet.species,
              style: pet.style ?? "realistic",
              petName: pet.name,
              breed: pet.breed,
            });
            const hadPrevious = Boolean(pet.spriteSheets?.[action.id]);
            const url = await hatchSpriteSheetWithAgy({
              provider: hatchEngine ?? "codex",
              petId: pet.id,
              petName: pet.name,
              breed: pet.breed,
              actionId: action.id,
              prompt,
              refPaths,
              cols: layout.cols,
              rows: layout.rows,
            });
            if (hadPrevious) {
              setRestorableActionIds((prev) => ({
                ...prev,
                [`${pet.id}:${action.id}`]: true,
              }));
            }
            await updateAndSave((prev) => ({
              ...prev,
              pets: prev.pets.map((p) =>
                p.id === pet.id
                  ? {
                      ...p,
                      spriteSheets: {
                        ...(p.spriteSheets ?? {}),
                        [action.id]: { url, cols: layout.cols, rows: layout.rows },
                      },
                      offlineReady: true,
                    }
                  : p
              ),
            }));
          } else {
            const imgUrl = await generatePetActionImageWithAgy({
              petId: pet.id,
              petName: pet.name,
              species: pet.species,
              breed: pet.breed,
              actionId: action.id,
              actionPrompt: getActionPromptForSpecies(
                action.id,
                pet.species,
                "image",
                pet.style ?? "realistic"
              ),
              refPaths,
            });
            await updateAndSave((prev) => ({
              ...prev,
              pets: prev.pets.map((p) =>
                p.id === pet.id
                  ? {
                      ...p,
                      actionImages: { ...(p.actionImages ?? {}), [action.id]: imgUrl },
                      offlineReady: true,
                    }
                  : p
              ),
            }));
          }
          done += 1;
        } catch (singleErr) {
          const msg = singleErr instanceof Error ? singleErr.message : String(singleErr);
          console.error(`Action ${action.id} failed:`, singleErr);
          setGenError(`动作「${displayName}」孵化失败：${msg}`);
          showToast(`动作「${displayName}」孵化失败（详情见上方红框）`);
        }
      }

      if (!cancelBatchRef.current) {
        showToast(`「${pet.name}」所选动作生成完成 (${done}/${total})！`);
      }
    } finally {
      setBatchRunning(false);
      setGeneratingClipId(null);
      setGenProgress(null);
    }
  };

  const handleCreatePet = async (mode: "hatch-sprite" | "vision-instant") => {
    setGenError(null);
    const trimmedName = newName.trim() || (newSpecies === "kid" ? "小宝贝" : "我的毛孩子");
    if (uploadedPhotos.length === 0) {
      setGenError("请至少上传 1 张清晰照片（支持 1–5 张多角度照片）");
      return;
    }

    const petId = `pet-${Date.now()}`;
    const breed =
      newBreed.trim() ||
      (newSpecies === "cat"
        ? "可爱猫咪"
        : newSpecies === "dog"
        ? "乖巧小狗"
        : newSpecies === "kid"
        ? "可爱萌娃"
        : "专属萌宠");
    const personality = newPersonality.trim() || "专属定制的桌面陪伴小伙伴";

    try {
      setGenProgress({
        stage: `正在为「${trimmedName}」执行 Apple Vision 透明抠图`,
        percent: 30,
        detail: "0.3 秒发丝级神经网络前景分离，生成 100% 真图还原透明形象…",
      });

      const savedRefPaths: string[] = [];
      for (let i = 0; i < Math.min(5, uploadedPhotos.length); i++) {
        const saved = await savePetAsset(petId, `ref_${i}.png`, uploadedPhotos[i]);
        savedRefPaths.push(saved.path);
      }

      // 1. Instant Apple Vision hairline cutout on the first uploaded photo -> 100% real fidelity immediately!
      let anchors: PetProfile["anchors"] = {};
      if (isTauriRuntime()) {
        try {
          const cutUrl = await cutoutUploadedPhoto(petId, "ref_0.png", "anchor_sitting.png");
          anchors = { sitting: cutUrl, lying: cutUrl, sleeping: cutUrl };
        } catch {
          anchors = { sitting: uploadedPhotos[0] };
        }
      } else {
        anchors = { sitting: uploadedPhotos[0] };
      }

      // 2. IMMEDIATELY register & activate the new pet so UI/Action tab always shows the NEW pet name (never "夹子")!
      const newPet: PetProfile = {
        id: petId,
        name: trimmedName,
        species: newSpecies,
        style: newStyle,
        breed,
        personality,
        createdAt: Date.now(),
        isBuiltin: false,
        referencePhotos: uploadedPhotos,
        anchors,
        spriteSheets: {},
        animImages: {},
        actionImages: {},
        clips: {},
        unlockedActions: [...ALL_ACTION_IDS],
        offlineReady: true,
      };

      await updateAndSave((prev) => ({
        ...prev,
        pets: [...prev.pets, newPet],
        settings: { ...prev.settings, activePetId: newPet.id },
      }));

      setNewName("");
      setNewBreed("");
      setNewPersonality("");
      setUploadedPhotos([]);
      setGenProgress(null);

      if (mode === "vision-instant") {
        setTab("playground");
        showToast(`「${newPet.name}」已通过 Apple Vision 透明抠图直接上线桌面！`);
        return;
      }

      // mode === "hatch-sprite": Codex hatch-pet style adaptive-frame transparent sprite sheet generation
      setTab("actions");
      if (selectedActionIds.length > 0) {
        showToast(`「${newPet.name}」已上桌！正在后台 Hatch 孵化所选 ${selectedActionIds.length} 个透明精灵表动作…`);
        void runBatchGenerateActions(newPet, "hatch", selectedActionIds, savedRefPaths);
      } else {
        showToast(`「${newPet.name}」已上桌！随时可在动作图鉴勾选动作进行孵化。`);
      }
    } catch (err) {
      setGenProgress(null);
      setGenError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGenerateSingleAction = async (
    actionId: PetActionId,
    engine: "hatch" | "agy"
  ) => {
    const displayName = getActionDisplayName(ACTION_MAP[actionId], activePet.species);
    setGeneratingClipId(actionId);
    try {
      if (engine === "hatch") {
        const layout = getActionSpriteLayout(actionId);
        setGenProgress({
          stage: `正在为「${activePet.name}」孵化「${displayName}」${layout.frames} 帧精灵表`,
          percent: 40,
          detail: `正在生成 ${layout.cols}×${layout.rows} (${layout.frames} 帧) 动作精灵表并逐格执行 Apple Vision 发丝级透明抠图…`,
        });
        const refPaths: string[] = [];
        for (let i = 0; i < Math.min(5, activePet.referencePhotos.length); i++) {
          const saved = await savePetAsset(activePet.id, `ref_${i}.png`, activePet.referencePhotos[i]);
          refPaths.push(saved.path);
        }
        const prompt = buildSpriteSheetPrompt({
          actionId,
          species: activePet.species,
          style: activePet.style ?? "realistic",
          petName: activePet.name,
          breed: activePet.breed,
        });
        const hadPrevious = Boolean(activePet.spriteSheets?.[actionId]);
        const url = await hatchSpriteSheetWithAgy({
          provider: hatchEngine ?? "codex",
          petId: activePet.id,
          petName: activePet.name,
          breed: activePet.breed,
          actionId,
          prompt,
          refPaths,
          cols: layout.cols,
          rows: layout.rows,
        });
        if (hadPrevious) {
          setRestorableActionIds((prev) => ({
            ...prev,
            [`${activePet.id}:${actionId}`]: true,
          }));
        }
        await updateAndSave((prev) => ({
          ...prev,
          pets: prev.pets.map((p) =>
            p.id === activePet.id
              ? {
                  ...p,
                  spriteSheets: {
                    ...(p.spriteSheets ?? {}),
                    [actionId]: { url, cols: layout.cols, rows: layout.rows },
                  },
                  offlineReady: true,
                }
              : p
          ),
        }));
        showToast(`动作「${displayName}」${layout.frames} 帧透明精灵表已孵化并缓存！`);
      } else {
        setGenProgress({
          stage: `正在生成「${displayName}」`,
          percent: 45,
          detail: "本机 agy (Nano Banana) 正在绘制专属透明动作立绘…",
        });
        const refPaths: string[] = [];
        for (let i = 0; i < Math.min(5, activePet.referencePhotos.length); i++) {
          const saved = await savePetAsset(activePet.id, `ref_${i}.png`, activePet.referencePhotos[i]);
          refPaths.push(saved.path);
        }
        const imgUrl = await generatePetActionImageWithAgy({
          petId: activePet.id,
          petName: activePet.name,
          species: activePet.species,
          breed: activePet.breed,
          actionId,
          actionPrompt: getActionPromptForSpecies(
            actionId,
            activePet.species,
            "image",
            activePet.style ?? "realistic"
          ),
          refPaths,
        });
        await updateAndSave((prev) => ({
          ...prev,
          pets: prev.pets.map((p) =>
            p.id === activePet.id
              ? {
                  ...p,
                  actionImages: { ...(p.actionImages ?? {}), [actionId]: imgUrl },
                  offlineReady: true,
                }
              : p
          ),
        }));
        showToast(`动作「${displayName}」透明立绘已生成并缓存！`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setGenError(`动作「${displayName}」孵化失败：${msg}`);
      showToast(`生成失败（详情见上方错误提示）`);
    } finally {
      setGeneratingClipId(null);
      setGenProgress(null);
    }
  };

  return (
    <div className="h-screen w-full overflow-hidden bg-[#faf8f5] text-stone-800 flex flex-col">
      {/* Top Header */}
      <header className="shrink-0 z-20 bg-white/90 backdrop-blur-md border-b border-stone-200/80 px-6 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white shadow-sm font-bold text-lg">
            🐾
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-stone-900">
                jo仔
              </h1>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {activeLocalProvider && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-medium">
              <Terminal className="w-3.5 h-3.5 text-emerald-600" />
              <span>已连接本机 {activeLocalProvider.command}</span>
            </div>
          )}
          {isTauriRuntime() && (
            <button
              onClick={async () => {
                const visible = await togglePetWindow();
                setPetVisible(visible);
                showToast(visible ? "桌面悬浮宠已显示" : "桌面悬浮宠已隐藏（可随时恢复）");
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-white text-xs font-medium transition ${
                petVisible
                  ? "bg-stone-900 hover:bg-stone-800"
                  : "bg-orange-500 hover:bg-orange-600 shadow-sm"
              }`}
            >
              {petVisible ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  隐藏桌宠
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  显示桌宠
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Main Navigation + Scrollable Content Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Sidebar Nav */}
        <aside className="w-52 shrink-0 bg-white/70 border-r border-stone-200/80 p-3 flex flex-col justify-between overflow-y-auto">
          <nav className="space-y-1">
            {[
              { id: "playground", label: "桌面互动台", icon: Sparkles },
              { id: "workshop", label: "照片定制工坊", icon: Camera },
              { id: "actions", label: `专属动作 (${activeSpeciesActions.length})`, icon: Film },
              { id: "settings", label: "引擎与桌面设置", icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id === "actions" && !batchRunning) {
                      setSelectedActionIds([]);
                    }
                    setTab(item.id as StudioTab);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                    active
                      ? "bg-orange-500 text-white shadow-sm"
                      : "text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Active Pet Mini Card */}
          <div className="p-3 rounded-xl bg-orange-50/80 border border-orange-200/60 space-y-1.5 mt-4">
            <div className="text-xs text-stone-500">当前桌面陪伴</div>
            <div className="font-bold text-stone-900 text-sm">{activePet.name}</div>
            <div className="text-[11px] text-stone-500 line-clamp-2">{activePet.breed}</div>
          </div>
        </aside>

        {/* Scrollable Content Workspace */}
        <main className="flex-1 min-h-0 overflow-y-auto p-6">
          {/* TAB 1: PLAYGROUND */}
          {tab === "playground" && (
            <div className="max-w-5xl mx-auto space-y-6 pb-10">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Interactive Live Stage */}
                <div className="lg:col-span-6 bg-white rounded-2xl border border-stone-200/80 shadow-sm p-5 flex flex-col items-center relative overflow-hidden">
                  <div className="w-full flex items-center justify-between mb-2">
                    <div>
                      <span className="text-sm font-bold text-stone-900">{activePet.name}</span>
                      <span className="ml-2 text-xs text-stone-500">{activePet.breed}</span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 text-xs font-medium">
                      姿势：
                      {snapshot?.currentPosture === "sitting"
                        ? "端坐"
                        : snapshot?.currentPosture === "lying"
                        ? "趴着"
                        : "蜷缩打盹"}
                    </span>
                  </div>

                  <div
                    className="w-full h-76 rounded-xl flex flex-col items-center justify-end pb-2 relative"
                    style={{
                      backgroundImage:
                        "radial-gradient(circle at 1px 1px, rgba(168,162,158,0.22) 1px, transparent 0)",
                      backgroundSize: "18px 18px",
                      backgroundColor: "#fdfbf7",
                    }}
                  >
                    <div className="h-9 flex items-end justify-center pb-1 pointer-events-none z-20 shrink-0">
                      {snapshot?.lastBubble && (
                        <div className="relative px-3 py-1 rounded-2xl bg-white text-stone-800 text-xs font-medium shadow border border-orange-200 max-w-[240px] truncate">
                          {snapshot.lastBubble}
                          <span className="absolute left-1/2 -translate-x-1/2 -bottom-1.5 w-2.5 h-2.5 bg-white border-r border-b border-orange-200 rotate-45" />
                        </div>
                      )}
                    </div>
                    <div
                      className="transition-opacity duration-150"
                      style={{ opacity: state.settings.petOpacity ?? 1 }}
                    >
                      <PetStageCanvas
                        pet={activePet}
                        fsm={fsmRef.current}
                        autoIdleBehavior={state.settings.autoIdleBehavior}
                        motionSpeed={state.settings.motionSpeed ?? 1}
                        smoothBlend={state.settings.smoothBlend ?? true}
                        size={240}
                        className="cursor-pointer"
                        onSnapshot={setSnapshot}
                        onClickPet={() => triggerPreviewAndDesktop("wave")}
                        onDoubleClickPet={() => triggerPreviewAndDesktop("head_pat")}
                      />
                    </div>
                  </div>

                  {/* FSM Transition Path Visualizer */}
                  <div className="w-full mt-3 px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/70 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-stone-400 font-medium">状态机:</span>
                      <span className="px-2 py-0.5 rounded-md bg-orange-500 text-white font-medium">
                        {snapshot?.activeStep.label ?? "端坐发呆"}
                      </span>
                      {snapshot?.queue.map((q, idx) => (
                        <React.Fragment key={`${q.clipId}-${idx}`}>
                          <span className="text-stone-400">→</span>
                          <span className="px-2 py-0.5 rounded-md bg-white border border-stone-200 text-stone-600">
                            {q.label}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quick Action Triggers (All 27 categorized) */}
                <div className="lg:col-span-6 flex flex-col gap-4">
                  <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-stone-900">
                        {activePet.name}的专属动作 ({activeSpeciesActions.length})
                      </h2>
                      <span className="text-[11px] text-stone-400">同步触发桌面宠</span>
                    </div>

                    {/* Category Filter Pills */}
                    <div className="flex flex-wrap gap-1.5">
                      {(Object.keys(categoryLabels) as ActionCategoryFilter[]).map((cat) => (
                        <button
                          key={cat}
                          onClick={() => setActionFilter(cat)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition ${
                            actionFilter === cat
                              ? "bg-orange-500 text-white"
                              : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                          }`}
                        >
                          {categoryLabels[cat]}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                      {filteredActions.map((action) => {
                        const isDirect = hasDirectActionAsset(activePet, action.id);
                        const isAvailable =
                          activePet.isBuiltin ||
                          action.id === "idle_sit" ||
                          hasActionAsset(activePet, action.id);
                        const isDragLoop =
                          action.id === "drag_left" ||
                          action.id === "drag_right" ||
                          action.id === "dangle";
                        const durationTag = isDragLoop
                          ? "拖拽"
                          : action.isLoop
                          ? "长期"
                          : "短期";
                        const badgeText = !isAvailable
                          ? `${durationTag} · 未生成`
                          : activePet.animImages?.[action.id]
                          ? `${durationTag} · 动图`
                          : activePet.spriteSheets?.[action.id]
                          ? `${durationTag} · 动效`
                          : !isDirect && isDragLoop
                          ? `${durationTag} · 镜像`
                          : activePet.clips[action.id]
                          ? `${durationTag} · 视频`
                          : activePet.actionImages?.[action.id]
                          ? `${durationTag} · 立绘`
                          : `${durationTag} · 动画`;
                        return (
                          <button
                            key={action.id}
                            disabled={!isAvailable}
                            title={
                              isAvailable
                                ? `触发「${getActionDisplayName(action, activePet.species)}」`
                                : "尚未生成该动作素材，请前往「专属动作」生成或导入"
                            }
                            onClick={() => isAvailable && triggerPreviewAndDesktop(action.id)}
                            className={`flex items-center justify-between px-2.5 py-2 rounded-xl border text-left transition group ${
                              isAvailable
                                ? "bg-stone-50 hover:bg-orange-50 border-stone-200/80 hover:border-orange-300 cursor-pointer"
                                : "bg-stone-50/50 border-stone-200/50 opacity-45 cursor-not-allowed"
                            }`}
                          >
                            <div className="min-w-0">
                              <div
                                className={`text-xs font-semibold truncate ${
                                  isAvailable
                                    ? "text-stone-800 group-hover:text-orange-700"
                                    : "text-stone-400"
                                }`}
                              >
                                {getActionDisplayName(action, activePet.species)}
                              </div>
                              <div className="text-[10px] text-stone-400">{badgeText}</div>
                            </div>
                            <Play
                              className={`w-3 h-3 shrink-0 ${
                                isAvailable
                                  ? "text-stone-400 group-hover:text-orange-500"
                                  : "text-stone-300"
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* My Pets Switcher + Export / Import */}
                  <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-stone-900">
                        我的宠物 ({state.pets.length})
                      </h2>
                      <div className="flex items-center gap-2.5">
                        {isTauriRuntime() && (
                          <button
                            onClick={async () => {
                              try {
                                const imported = await importPetFromZip();
                                if (!imported) return;
                                await updateAndSave((prev) => ({
                                  ...prev,
                                  pets: [...prev.pets, imported],
                                  settings: { ...prev.settings, activePetId: imported.id },
                                }));
                                showToast(`已成功导入「${imported.name}」并上线桌面！`);
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : "导入失败");
                              }
                            }}
                            className="text-xs text-stone-600 hover:text-orange-600 font-medium flex items-center gap-1"
                          >
                            <Upload className="w-3.5 h-3.5" /> 导入宠物包
                          </button>
                        )}
                        <button
                          onClick={() => setTab("workshop")}
                          className="text-xs text-orange-600 hover:text-orange-700 font-medium flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> 定制新角色
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {state.pets.map((pet) => {
                        const isSelected = pet.id === activePet.id;
                        return (
                          <div
                            key={pet.id}
                            onClick={() =>
                              updateAndSave((prev) => ({
                                ...prev,
                                settings: { ...prev.settings, activePetId: pet.id },
                              }))
                            }
                            className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition ${
                              isSelected
                                ? "bg-orange-50/90 border-orange-400"
                                : "bg-stone-50/70 border-stone-200/80 hover:bg-stone-100/80"
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              {pet.anchors.sitting || pet.referencePhotos[0] ? (
                                <img
                                  src={pet.anchors.sitting || pet.referencePhotos[0]}
                                  alt={pet.name}
                                  className="w-9 h-9 rounded-lg object-cover bg-white border border-stone-200"
                                />
                              ) : (
                                <div
                                  className="w-9 h-9 rounded-lg flex items-center justify-center text-base"
                                  style={{ background: pet.palette?.primary ?? "#fb923c" }}
                                >
                                  {pet.species === "dog"
                                    ? "🐶"
                                    : pet.species === "kid"
                                    ? "👶"
                                    : "🐱"}
                                </div>
                              )}
                              <div>
                                <div className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                                  {pet.name}
                                  {pet.isBuiltin && (
                                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-stone-200 text-stone-600 font-normal">
                                      内置示例
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-stone-500">{pet.breed}</div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {isSelected && (
                                <span className="text-[11px] text-orange-600 font-semibold">
                                  陪伴中
                                </span>
                              )}
                              {!pet.isBuiltin && isTauriRuntime() && (
                                <button
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                      const outPath = await exportPetToZip(pet);
                                      if (outPath) {
                                        showToast(`已导出「${pet.name}」至 ${outPath}`);
                                      }
                                    } catch (err) {
                                      showToast(err instanceof Error ? err.message : "导出失败");
                                    }
                                  }}
                                  className="p-1.5 text-stone-400 hover:text-orange-600 rounded-lg"
                                  title="整体导出宠物包 (.minijo.zip)"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {!pet.isBuiltin && (
                                <button
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    const next = await removePet(state, pet.id);
                                    setState(next);
                                    showToast(`已移除「${pet.name}」并清理离线缓存`);
                                  }}
                                  className="p-1.5 text-stone-400 hover:text-rose-500 rounded-lg"
                                  title="删除宠物"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PHOTO WORKSHOP */}
          {tab === "workshop" && (
            <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-stone-200/80 shadow-sm p-6 space-y-6 mb-10">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-stone-900">
                    照片定制专属桌面伴侣（支持毛孩子 & 萌娃）
                  </h2>
                  <p className="text-xs text-stone-500 mt-1">
                    上传 1–5 张自家宠物或小朋友的清晰照片。选择「萌娃 / 小朋友」时将自动生成超可爱的 Q 版 3D 盲盒 / 插画风动作，创建后自动批量生成全部{" "}
                    <strong>27 个完整动作</strong>。
                  </p>
                </div>
                <button
                  onClick={handleOpenQrUpload}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 text-xs font-semibold transition"
                >
                  <QrCode className="w-4 h-4" />
                  手机扫码传图
                </button>
              </div>

              {/* Photo Dropzone */}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handlePhotoUpload(e.target.files)}
                />
                <div className="grid grid-cols-5 gap-3">
                  {uploadedPhotos.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-square rounded-xl overflow-hidden border border-stone-200 group"
                    >
                      <img src={src} alt={`photo-${idx}`} className="w-full h-full object-cover" />
                      <button
                        onClick={() =>
                          setUploadedPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-stone-900/75 text-white text-xs opacity-0 group-hover:opacity-100 transition"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  {uploadedPhotos.length < 5 && (
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="aspect-square rounded-xl border-2 border-dashed border-stone-300 hover:border-orange-400 hover:bg-orange-50/40 flex flex-col items-center justify-center gap-1.5 text-stone-400 hover:text-orange-600 transition"
                    >
                      <Upload className="w-5 h-5" />
                      <span className="text-[11px] font-medium">
                        上传照片 ({uploadedPhotos.length}/5)
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Pet / Kid Profile Form */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    {newSpecies === "kid" ? "小朋友昵称 / 小名" : "宠物昵称"}
                  </label>
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={newSpecies === "kid" ? "例如：小糯米 / 乐乐" : "例如：团子 / 旺财"}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    角色类型
                  </label>
                  <select
                    value={newSpecies}
                    onChange={(e) => {
                      const sp = e.target.value as PetSpecies;
                      setNewSpecies(sp);
                      setSelectedActionIds(getFeaturedActionsForSpecies(sp));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
                  >
                    <option value="cat">🐱 猫咪 Cat</option>
                    <option value="dog">🐶 狗狗 Dog</option>
                    <option value="kid">👶 萌娃 / 小朋友 Kid</option>
                    <option value="other">✨ 其他萌宠</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    生成画风（还原度控制）
                  </label>
                  <select
                    value={newStyle}
                    onChange={(e) => setNewStyle(e.target.value as RenderStyle)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
                  >
                    <option value="realistic">📸 写实高还原（推荐）</option>
                    <option value="chibi">🎨 轻 Q 版萌系（保留五官/花纹）</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  {newSpecies === "kid" ? "外貌 / 发型 / 服饰特征（选填）" : "品种 / 花纹特征（选填）"}
                </label>
                <input
                  value={newBreed}
                  onChange={(e) => setNewBreed(e.target.value)}
                  placeholder={
                    newSpecies === "kid"
                      ? "例如：齐刘海、小酒窝、穿黄色卫衣"
                      : "例如：橘白猫、下巴小白斑"
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>

              {/* Freely choose which species-specific actions to generate */}
              <div className="p-4 rounded-xl bg-orange-50/60 border border-orange-200/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-stone-900">
                      自由选择要生成的专属动作（已选 {selectedActionIds.length} / {workshopSpeciesActions.length}）
                    </div>
                    <div className="text-[11px] text-stone-500 mt-0.5">
                      已根据「{newSpecies === "kid" ? "萌娃" : newSpecies === "dog" ? "狗狗" : "猫咪"}」自动匹配专属动作库，后续也可按需补全
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedActionIds(getFeaturedActionsForSpecies(newSpecies))
                      }
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-orange-100 border border-orange-200 text-orange-700 font-medium transition"
                    >
                      招牌 6 动作
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedActionIds(workshopSpeciesActions.map((a) => a.id))
                      }
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 font-medium transition"
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedActionIds([])}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-stone-500 transition"
                    >
                      清空
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                  {workshopSpeciesActions.map((action) => {
                    const checked = selectedActionIds.includes(action.id);
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={() => toggleSelectedAction(action.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                          checked
                            ? "bg-orange-500 text-white border-orange-500 shadow-sm"
                            : "bg-white text-stone-600 border-stone-200 hover:border-orange-300"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {getActionDisplayName(action, newSpecies)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Generation Progress */}
              {genProgress && (
                <div className="p-4 rounded-xl bg-orange-50 border border-orange-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-orange-800">
                    <span>{genProgress.stage}</span>
                    <span>{genProgress.percent}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-orange-200/70 overflow-hidden">
                    <div
                      className="h-full bg-orange-500 transition-all duration-300"
                      style={{ width: `${genProgress.percent}%` }}
                    />
                  </div>
                  <p className="text-xs text-orange-700">{genProgress.detail}</p>
                </div>
              )}

              {genError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {genError}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  disabled={Boolean(genProgress) || batchRunning}
                  onClick={() => handleCreatePet("vision-instant")}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition"
                >
                  <Sparkles className="w-4 h-4" />
                  1 秒 Vision 真透明抠图上桌（100% 还原）
                </button>
                {hatchEngine && (
                  <button
                    disabled={Boolean(genProgress) || batchRunning}
                    onClick={() => handleCreatePet("hatch-sprite")}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-sm font-medium transition"
                  >
                    <Wand2 className="w-4 h-4" />
                    用本机 {hatchEngine} Hatch 孵化动作精灵表
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: SPECIES-SPECIFIC ACTION CATALOG & VIDEO/GIF IMPORTER */}
          {tab === "actions" && (
            <div className="max-w-5xl mx-auto space-y-5 pb-10">
              <input
                ref={mediaImportInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,image/gif,image/webp"
                className="hidden"
                onChange={(e) => handleImportActionMedia(e.target.files)}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-stone-900">
                    专属动作图鉴 ({activeSpeciesActions.length}) · {activePet.name}
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    已按「{activePet.species === "kid" ? "萌娃" : activePet.species === "dog" ? "狗狗" : "猫咪"}」定制专属动作，全部免费可用；自定义角色可自由勾选按需生成素材。
                  </p>
                </div>

                {!activePet.isBuiltin && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs px-2.5 py-1 rounded-full bg-stone-100 text-stone-700 font-medium">
                      专属素材 {generatedCount}/{activeSpeciesActions.length}
                    </span>
                    {!batchRunning && (
                      <>
                        <button
                          onClick={() =>
                            setSelectedActionIds(
                              activeSpeciesActions
                                .filter((a) => !hasActionAsset(activePet, a.id))
                                .map((a) => a.id)
                            )
                          }
                          className="px-2.5 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 text-xs font-medium transition"
                        >
                          勾选未生成
                        </button>
                        <button
                          onClick={() => setSelectedActionIds([])}
                          className="px-2.5 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-100 text-stone-500 text-xs transition"
                        >
                          清空 ({selectedActionIds.length})
                        </button>
                      </>
                    )}
                    {batchRunning ? (
                      <button
                        onClick={() => {
                          cancelBatchRef.current = true;
                        }}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition"
                      >
                        <Square className="w-3 h-3" /> 停止批量生成
                      </button>
                    ) : (
                      <>
                        {hatchEngine && (
                          <button
                            disabled={selectedActionIds.length === 0}
                            onClick={() => {
                              const validIds = selectedActionIds.filter((id) => {
                                const act = ACTION_MAP[id];
                                return Boolean(act && act.species.includes(activePet.species));
                              });
                              if (validIds.length === 0) return;
                              const newActions = validIds.filter(
                                (id) => !activePet.spriteSheets?.[id]
                              );
                              const regenActions = validIds.filter((id) =>
                                Boolean(activePet.spriteSheets?.[id])
                              );
                              setBatchConfirmState({ newActions, regenActions });
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-45 text-white text-xs font-semibold transition"
                          >
                            <Wand2 className="w-3.5 h-3.5" /> {hatchEngine} 孵化已选 ({selectedActionIds.length})
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Live Batch Progress Bar */}
              {genProgress && (
                <div className="p-4 rounded-xl bg-orange-50 border border-orange-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-orange-800">
                    <span>{genProgress.stage}</span>
                    <span>{genProgress.percent}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-orange-200/70 overflow-hidden">
                    <div
                      className="h-full bg-orange-500 transition-all duration-300"
                      style={{ width: `${genProgress.percent}%` }}
                    />
                  </div>
                  <p className="text-xs text-orange-700">{genProgress.detail}</p>
                </div>
              )}

              {/* Visible Error Box in Actions Tab */}
              {genError && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1.5 relative select-text">
                  <div className="flex items-center justify-between font-bold text-rose-900">
                    <span>孵化失败详情</span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(genError).catch(() => {});
                          showToast("已复制错误信息");
                        }}
                        className="text-rose-600 hover:text-rose-900 px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-200 font-medium"
                      >
                        复制
                      </button>
                      <button
                        onClick={() => setGenError(null)}
                        className="text-rose-500 hover:text-rose-800 px-1"
                      >
                        关闭 ✕
                      </button>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-rose-700 max-h-44 overflow-y-auto select-text cursor-text">
                    {genError}
                  </pre>
                </div>
              )}

              {/* Category + Generated Status Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(categoryLabels) as ActionCategoryFilter[]).map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setActionFilter(cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                        actionFilter === cat
                          ? "bg-orange-500 text-white shadow-sm"
                          : "bg-white border border-stone-200 text-stone-600 hover:bg-stone-100"
                      }`}
                    >
                      {categoryLabels[cat]}
                    </button>
                  ))}
                </div>

                {!activePet.isBuiltin && (
                  <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-stone-200 text-xs">
                    {[
                      { id: "all", label: `全部 (${activeSpeciesActions.length})` },
                      { id: "generated", label: `已生成 (${generatedCount})` },
                      {
                        id: "ungenerated",
                        label: `未生成 (${activeSpeciesActions.length - generatedCount})`,
                      },
                    ].map((s) => (
                      <button
                        key={s.id}
                        onClick={() =>
                          setGenStatusFilter(s.id as "all" | "generated" | "ungenerated")
                        }
                        className={`px-2.5 py-1 rounded-lg font-medium transition ${
                          genStatusFilter === s.id
                            ? s.id === "generated"
                              ? "bg-emerald-600 text-white"
                              : "bg-stone-900 text-white"
                            : "text-stone-600 hover:bg-stone-100"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredActions.map((action) => {
                  const hasAnim = Boolean(activePet.animImages?.[action.id]);
                  const spriteEntry = activePet.spriteSheets?.[action.id];
                  const hasSprite = Boolean(spriteEntry);
                  const hasImg = Boolean(activePet.actionImages?.[action.id]);
                  const isMirrored =
                    !hasAnim &&
                    !hasSprite &&
                    !hasImg &&
                    hasActionAsset(activePet, action.id);
                  const isGenerated =
                    activePet.isBuiltin || hasAnim || hasSprite || hasImg || isMirrored;
                  const isBusy = generatingClipId === action.id;
                  return (
                    <div
                      key={action.id}
                      className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 shadow-sm transition ${
                        isGenerated && !activePet.isBuiltin
                          ? "bg-emerald-50/35 border-emerald-300"
                          : "bg-white border-stone-200/80"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {!activePet.isBuiltin && (
                            <input
                              type="checkbox"
                              checked={selectedActionIds.includes(action.id)}
                              onChange={() => toggleSelectedAction(action.id)}
                              className="mt-1 w-4 h-4 accent-orange-500 cursor-pointer shrink-0"
                            />
                          )}
                          {hasAnim || hasImg ? (
                            <img
                              src={
                                activePet.animImages?.[action.id] ??
                                activePet.actionImages?.[action.id]
                              }
                              alt={action.name}
                              className="w-12 h-12 rounded-xl object-contain bg-white border border-emerald-200 shrink-0"
                            />
                          ) : spriteEntry ? (
                            <div
                              role="img"
                              aria-label={action.name}
                              className="w-12 h-12 rounded-xl bg-white border border-emerald-200 shrink-0 bg-no-repeat"
                              style={{
                                backgroundImage: `url("${spriteEntry.url}")`,
                                backgroundSize: `${spriteEntry.cols * 100}% ${spriteEntry.rows * 100}%`,
                                backgroundPosition: "0% 0%",
                              }}
                            />
                          ) : null}
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-stone-900">
                                {getActionDisplayName(action, activePet.species)}
                              </span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                  action.id === "drag_left" ||
                                  action.id === "drag_right" ||
                                  action.id === "dangle"
                                    ? "bg-sky-50 text-sky-700 border border-sky-200/80"
                                    : action.isLoop
                                    ? "bg-indigo-50 text-indigo-700 border border-indigo-200/80"
                                    : "bg-stone-100 text-stone-500"
                                }`}
                              >
                                {action.id === "drag_left" ||
                                action.id === "drag_right" ||
                                action.id === "dangle"
                                  ? "拖拽循环"
                                  : action.isLoop
                                  ? "长期持续"
                                  : "短期互动"}
                              </span>
                              <span className="text-[11px] text-stone-400">
                                {action.englishName}
                              </span>
                            </div>
                            <p className="text-xs text-stone-500 mt-1">
                              {getActionDescription(action, activePet.species)}
                            </p>
                          </div>
                        </div>
                        {activePet.isBuiltin ? (
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3 h-3" /> 内置已就绪
                          </span>
                        ) : isGenerated ? (
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-600 text-white font-medium">
                            <CheckCircle2 className="w-3 h-3" />
                            {hasAnim
                              ? "已生成·动图"
                              : hasSprite
                              ? "已生成·动效"
                              : isMirrored
                              ? "已就绪·镜像"
                              : "已生成·立绘"}
                          </span>
                        ) : (
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-500 font-medium border border-stone-200">
                            未生成
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                        <button
                          onClick={() => handleCopyVideoPrompt(action.id)}
                          title="复制专为可灵 / 即梦 / 海螺 / Veo 等图生视频工具优化的绿幕视频 Prompt"
                          className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-medium flex items-center gap-1 transition"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedPromptId === action.id ? "已复制 Prompt ✓" : "复制视频 Prompt"}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => triggerPreviewAndDesktop(action.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-orange-100 text-stone-700 hover:text-orange-700 text-xs font-medium flex items-center gap-1 transition"
                          >
                            <Play className="w-3 h-3" /> 演示
                          </button>
                          {!activePet.isBuiltin && (
                            <button
                              disabled={Boolean(generatingClipId) || batchRunning}
                              onClick={() => {
                                mediaImportActionRef.current = action.id;
                                mediaImportInputRef.current?.click();
                              }}
                              title="导入 MP4/MOV 绿幕视频自动转透明动图，或直接导入透明 GIF/WebP"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-center gap-1 transition"
                            >
                              <Upload className="w-3 h-3" /> 导入视频/GIF
                            </button>
                          )}
                          {!activePet.isBuiltin &&
                            restorableActionIds[`${activePet.id}:${action.id}`] && (
                              <button
                                disabled={Boolean(generatingClipId) || batchRunning}
                                onClick={async () => {
                                  try {
                                    const url = await restorePrevSpriteSheet(
                                      activePet.id,
                                      action.id
                                    );
                                    const existing = activePet.spriteSheets?.[action.id];
                                    const layout = getActionSpriteLayout(action.id);
                                    await updateAndSave((prev) => ({
                                      ...prev,
                                      pets: prev.pets.map((p) =>
                                        p.id === activePet.id
                                          ? {
                                              ...p,
                                              spriteSheets: {
                                                ...(p.spriteSheets ?? {}),
                                                [action.id]: {
                                                  url,
                                                  cols: existing?.cols ?? layout.cols,
                                                  rows: existing?.rows ?? layout.rows,
                                                },
                                              },
                                            }
                                          : p
                                      ),
                                    }));
                                    showToast(
                                      `已还原「${getActionDisplayName(action, activePet.species)}」上一版素材！`
                                    );
                                  } catch (err) {
                                    showToast(
                                      err instanceof Error ? err.message : "还原上一版失败"
                                    );
                                  }
                                }}
                                title="换回重新孵化前的上一版精灵表（再次点击可来回切换对比）"
                                className="px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-amber-100 text-stone-700 hover:text-amber-800 text-xs font-medium transition"
                              >
                                还原上一版
                              </button>
                            )}
                          {!activePet.isBuiltin && hasAgy && (
                            <button
                              disabled={Boolean(generatingClipId) || batchRunning}
                              onClick={() => handleGenerateSingleAction(action.id, "hatch")}
                              className="px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1 transition"
                            >
                              <Wand2 className="w-3 h-3" />
                              {isBusy ? "孵化中…" : hasSprite ? "重新孵化" : "Hatch 孵化"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: SETTINGS */}
          {tab === "settings" && (
            <div className="max-w-3xl mx-auto space-y-5 pb-10">
              {/* Local AI CLI Bridge */}
              <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-emerald-600" />
                    <h2 className="text-sm font-bold text-stone-900">
                      本机已安装 AI 引擎（复用登录态 · 无需 API Key）
                    </h2>
                  </div>
                  <button
                    onClick={() =>
                      detectLocalAiProviders().then((list) => {
                        setLocalProviders(list);
                        showToast("已重新扫描本机 AI 引擎");
                      })
                    }
                    className="text-xs text-orange-600 hover:text-orange-700 font-medium"
                  >
                    重新检测
                  </button>
                </div>
                <p className="text-xs text-stone-500">
                  自动桥接本机已安装的 Antigravity (`agy`，内置 Nano Banana 可直接生图)、Codex (`codex`)、Claude Code (`claude`) 或 Ollama。
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {localProviders.map((prov) => {
                    const selected = state.settings.localAiProvider === prov.id;
                    return (
                      <button
                        key={prov.id}
                        disabled={!prov.available}
                        onClick={() => {
                          updateAndSave((prev) => ({
                            ...prev,
                            settings: { ...prev.settings, localAiProvider: prov.id },
                          }));
                          showToast(`已切换本机 AI 引擎为 ${prov.name}`);
                        }}
                        className={`p-3 rounded-xl border text-left transition ${
                          selected && prov.available
                            ? "bg-emerald-50/80 border-emerald-400"
                            : prov.available
                            ? "bg-stone-50 border-stone-200 hover:border-orange-300"
                            : "bg-stone-50/50 border-stone-200/60 opacity-50 cursor-not-allowed"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-stone-900">{prov.name}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                              prov.available
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-stone-200 text-stone-500"
                            }`}
                          >
                            {prov.available ? "已就绪" : "未安装"}
                          </span>
                        </div>
                        <div className="text-[11px] text-stone-400 font-mono truncate mt-1">
                          {prov.available ? prov.path : `未在 PATH 中检测到 ${prov.command}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Desktop Window Preferences */}
              <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Heart className="w-4 h-4 text-rose-500" />
                  <h2 className="text-sm font-bold text-stone-900">桌面悬浮窗与陪伴行为</h2>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-stone-800">
                      桌宠缩放大小 ({Math.round(state.settings.petScale * 100)}%)
                    </div>
                    <div className="text-[11px] text-stone-500">
                      直接按住桌宠即可拖动位置，右键菜单也可快速调节尺寸与水平翻转
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={1.5}
                    step={0.05}
                    value={state.settings.petScale}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      resizePetWindow(val);
                      updateAndSave((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, petScale: val },
                      }));
                    }}
                    className="w-40 accent-orange-500"
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                  <div>
                    <div className="text-xs font-semibold text-stone-800">
                      宠物不透明度 ({Math.round((state.settings.petOpacity ?? 1) * 100)}%)
                    </div>
                    <div className="text-[11px] text-stone-500">
                      放大桌宠时可以适当调淡透明度，避免遮挡背后视线
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="range"
                      min={0.2}
                      max={1.0}
                      step={0.05}
                      value={state.settings.petOpacity ?? 1}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAndSave((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, petOpacity: val },
                        }));
                      }}
                      className="w-40 accent-orange-500"
                    />
                    <span className="w-10 text-right text-xs font-semibold text-orange-600 tabular-nums">
                      {Math.round((state.settings.petOpacity ?? 1) * 100)}%
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                  <div>
                    <div className="text-xs font-semibold text-stone-800">
                      动作柔和节奏 ({(state.settings.motionSpeed ?? 1).toFixed(1)}x)
                    </div>
                    <div className="text-[11px] text-stone-500">
                      调节整体动作快慢（默认 1.0x，调低更舒缓柔和，调高更活泼）
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="range"
                      min={0.3}
                      max={2.0}
                      step={0.1}
                      value={state.settings.motionSpeed ?? 1}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateAndSave((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, motionSpeed: val },
                        }));
                      }}
                      className="w-40 accent-orange-500"
                    />
                    <span className="w-10 text-right text-xs font-semibold text-orange-600 tabular-nums">
                      {(state.settings.motionSpeed ?? 1).toFixed(1)}x
                    </span>
                  </div>
                </div>

                {[
                  {
                    key: "smoothBlend" as const,
                    title: "60fps 柔和丝滑帧融合",
                    desc: "开启后帧与帧之间、动作切换时自动平滑渐隐融合，告别生硬跳变",
                  },
                  {
                    key: "alwaysOnTop" as const,
                    title: "桌面始终置顶",
                    desc: "让桌宠悬浮在其他应用窗口之上随时陪伴",
                    onChange: (v: boolean) => setPetAlwaysOnTop(v),
                  },
                  {
                    key: "autoIdleBehavior" as const,
                    title: "自主生命感待机",
                    desc: "长时间未互动时，自动随机做出歪头、伸懒腰、踩奶、趴下或打盹等动作",
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between py-2 border-t border-stone-100"
                  >
                    <div>
                      <div className="text-xs font-semibold text-stone-800">{item.title}</div>
                      <div className="text-[11px] text-stone-500">{item.desc}</div>
                    </div>
                    <button
                      onClick={() => {
                        const nextVal = !state.settings[item.key];
                        item.onChange?.(nextVal);
                        updateAndSave((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, [item.key]: nextVal },
                        }));
                      }}
                      className={`w-11 h-6 rounded-full transition p-0.5 ${
                        state.settings[item.key] ? "bg-orange-500" : "bg-stone-300"
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                          state.settings[item.key] ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>

              {/* System & Offline Cache Diagnostics */}
              <div className="bg-white rounded-2xl border border-stone-200/80 shadow-sm p-5 space-y-2.5 text-xs">
                <div className="flex items-center gap-2 mb-1">
                  <HardDrive className="w-4 h-4 text-stone-500" />
                  <h2 className="text-sm font-bold text-stone-900">本地离线缓存与跨平台环境</h2>
                </div>
                <div className="flex justify-between py-1 border-b border-stone-100">
                  <span className="text-stone-500">运行架构</span>
                  <span className="font-mono text-stone-800">
                    Tauri v2 (macOS WKWebView / Windows WebView2) + 内置透明抠图引擎
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-stone-500 shrink-0">离线素材缓存目录</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-stone-600 truncate max-w-xs">{cacheDir}</span>
                    {isTauriRuntime() && (
                      <button
                        onClick={() => openCacheDir()}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 font-medium transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5" /> 打开文件夹
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile QR Upload Modal */}
      {qrModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={handleCloseQrUpload}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-stone-200 p-6 space-y-4 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={handleCloseQrUpload}
              className="absolute top-4 right-4 p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">手机扫码直接传图</h3>
                <p className="text-[11px] text-stone-500">请保持手机与电脑连接同一 Wi-Fi</p>
              </div>
            </div>

            {qrError ? (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {qrError}
              </div>
            ) : qrDataUrl ? (
              <div className="flex flex-col items-center gap-3 py-2">
                <div className="p-3 rounded-2xl bg-white border-2 border-orange-200 shadow-sm">
                  <img src={qrDataUrl} alt="手机扫码传图二维码" className="w-48 h-48" />
                </div>
                <p className="text-xs text-stone-600 text-center leading-relaxed">
                  用手机<strong>相机或微信扫一扫</strong>，从相册选择 1–5 张宠物或小朋友照片，点发送即可秒传到这里。
                </p>
                <div className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-stone-200 text-[10px] font-mono text-stone-400 truncate text-center">
                  {qrServerUrl}
                </div>
              </div>
            ) : (
              <div className="h-52 flex items-center justify-center text-xs text-stone-400">
                正在启动局域网传图服务…
              </div>
            )}
          </div>
        </div>
      )}

      {/* Batch Hatch Confirmation Modal */}
      {batchConfirmState && activePet && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setBatchConfirmState(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-stone-200 p-6 space-y-4 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setBatchConfirmState(null)}
              className="absolute top-4 right-4 p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
                <Wand2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">
                  确认批量孵化 · {activePet.name}
                </h3>
                <p className="text-[11px] text-stone-500">
                  共选 {batchConfirmState.newActions.length + batchConfirmState.regenActions.length} 个动作（引擎：{hatchEngine}）
                </p>
              </div>
            </div>

            <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
              {batchConfirmState.newActions.length > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-2">
                  <div className="text-xs font-semibold text-emerald-800">
                    新生成动作 ({batchConfirmState.newActions.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {batchConfirmState.newActions.map((id) => {
                      const act = ACTION_MAP[id];
                      const layout = getActionSpriteLayout(id);
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-[11px] text-emerald-800 font-medium"
                        >
                          {getActionDisplayName(act, activePet.species)}
                          <span className="text-[10px] text-emerald-500">{layout.frames}帧</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {batchConfirmState.regenActions.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2">
                  <div className="text-xs font-semibold text-amber-800">
                    将重新生成并覆盖 ({batchConfirmState.regenActions.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {batchConfirmState.regenActions.map((id) => {
                      const act = ACTION_MAP[id];
                      const layout = getActionSpriteLayout(id);
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-[11px] text-amber-800 font-medium"
                        >
                          {getActionDisplayName(act, activePet.species)}
                          <span className="text-[10px] text-amber-500">{layout.frames}帧</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                onClick={() => setBatchConfirmState(null)}
                className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-medium transition"
              >
                取消
              </button>
              {batchConfirmState.newActions.length > 0 &&
                batchConfirmState.regenActions.length > 0 && (
                  <button
                    onClick={() => {
                      const ids = [...batchConfirmState.newActions];
                      setBatchConfirmState(null);
                      void runBatchGenerateActions(activePet, "hatch", ids, undefined, false);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                  >
                    仅生成新动作 ({batchConfirmState.newActions.length})
                  </button>
                )}
              <button
                onClick={() => {
                  const ids = [
                    ...batchConfirmState.newActions,
                    ...batchConfirmState.regenActions,
                  ];
                  setBatchConfirmState(null);
                  void runBatchGenerateActions(activePet, "hatch", ids, undefined, true);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition"
              >
                {batchConfirmState.regenActions.length > 0 &&
                batchConfirmState.newActions.length === 0
                  ? `确认重新孵化 (${batchConfirmState.regenActions.length})`
                  : batchConfirmState.regenActions.length > 0
                  ? `全部孵化含重生成 (${batchConfirmState.newActions.length + batchConfirmState.regenActions.length})`
                  : `开始孵化 (${batchConfirmState.newActions.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-medium shadow-xl flex items-center gap-2">
          <Keyboard className="w-3.5 h-3.5 text-orange-400" />
          {toast}
        </div>
      )}
    </div>
  );
};
