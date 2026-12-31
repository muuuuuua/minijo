import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { emit, listen, UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { PetProfile } from "../types/pet";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // ignore in non-tauri
  }
}

export async function setPetClickThrough(ignore: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_pet_click_through", { ignore });
  } catch {
    // ignore
  }
}

export async function setPetAlwaysOnTop(onTop: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_pet_always_on_top", { onTop });
  } catch {
    // ignore
  }
}

export async function resizePetWindow(scale: number): Promise<void> {
  if (!isTauriRuntime()) return;
  const width = Math.round(220 * scale);
  const height = Math.round(240 * scale);
  try {
    await invoke("resize_pet_window", { width, height });
  } catch {
    // ignore
  }
}

export async function openStudioWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("open_studio_window");
  } catch {
    // ignore
  }
}

export async function isPetWindowVisible(): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  try {
    return await invoke<boolean>("is_pet_window_visible");
  } catch {
    return true;
  }
}

export async function togglePetWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  try {
    return await invoke<boolean>("toggle_pet_window");
  } catch {
    return true;
  }
}

export async function hidePetWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("hide_pet_window");
  } catch {
    // ignore
  }
}

export async function resetPetPosition(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("reset_pet_position");
  } catch {
    // ignore
  }
}

export interface NativeContextMenuPayload {
  active_pet_id: string;
  active_species: string;
  available_actions: string[];
  pets: { id: string; name: string }[];
  scale: number;
  flip_x: boolean;
  always_on_top: boolean;
  click_through: boolean;
  auto_idle: boolean;
}

export async function showPetContextMenu(state: NativeContextMenuPayload): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invoke("show_pet_context_menu", { state });
    return true;
  } catch {
    return false;
  }
}

export async function generatePetAnchorsWithAgy(params: {
  petId: string;
  petName: string;
  species: string;
  style?: string;
  breed: string;
  refPaths: string[];
}): Promise<{
  sittingUrl?: string;
  lyingUrl?: string;
  sleepingUrl?: string;
  log: string;
}> {
  const res = await invoke<{
    sitting_path: string | null;
    lying_path: string | null;
    sleeping_path: string | null;
    log: string;
  }>("generate_pet_anchors_with_agy", {
    petId: params.petId,
    petName: params.petName,
    species: params.species,
    style: params.style ?? "realistic",
    breed: params.breed,
    refPaths: params.refPaths,
  });
  return {
    sittingUrl: res.sitting_path ? convertFileSrc(res.sitting_path) : undefined,
    lyingUrl: res.lying_path ? convertFileSrc(res.lying_path) : undefined,
    sleepingUrl: res.sleeping_path ? convertFileSrc(res.sleeping_path) : undefined,
    log: res.log,
  };
}

export async function generatePetActionImageWithAgy(params: {
  petId: string;
  petName: string;
  species: string;
  breed: string;
  actionId: string;
  actionPrompt: string;
  refPaths: string[];
}): Promise<string> {
  const path = await invoke<string>("generate_pet_action_image_with_agy", {
    petId: params.petId,
    petName: params.petName,
    species: params.species,
    breed: params.breed,
    actionId: params.actionId,
    actionPrompt: params.actionPrompt,
    refPaths: params.refPaths,
  });
  return convertFileSrc(path);
}

export async function convertVideoToTransparentAnim(params: {
  petId: string;
  actionId: string;
  inputFilename: string;
  chromaColor?: "0x00FF00" | "0xFFFFFF" | "none";
  format?: "webp" | "gif";
}): Promise<{ outputPath: string; assetUrl: string; message: string }> {
  const res = await invoke<{ output_path: string; success: boolean; message: string }>(
    "convert_video_to_transparent_anim",
    {
      petId: params.petId,
      actionId: params.actionId,
      inputFilename: params.inputFilename,
      chromaColor: params.chromaColor ?? "0x00FF00",
      format: params.format ?? "webp",
    }
  );
  return {
    outputPath: res.output_path,
    assetUrl: convertFileSrc(res.output_path),
    message: res.message,
  };
}

export async function getCacheDir(): Promise<string> {
  if (!isTauriRuntime()) return "IndexedDB / localStorage (Browser Mode)";
  return await invoke<string>("get_cache_dir");
}

export async function openCacheDir(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_cache_dir");
}

export async function cutoutUploadedPhoto(
  petId: string,
  inputFilename: string,
  outputFilename: string
): Promise<string> {
  const path = await invoke<string>("cutout_uploaded_photo", {
    petId,
    inputFilename,
    outputFilename,
  });
  return convertFileSrc(path);
}

export async function hatchSpriteSheetWithAgy(params: {
  provider?: "codex" | "agy";
  petId: string;
  petName: string;
  breed: string;
  actionId: string;
  prompt: string;
  refPaths: string[];
  cols?: number;
  rows?: number;
}): Promise<string> {
  const path = await invoke<string>("hatch_sprite_sheet_with_agy", {
    provider: params.provider ?? "codex",
    petId: params.petId,
    petName: params.petName,
    breed: params.breed,
    actionId: params.actionId,
    prompt: params.prompt,
    refPaths: params.refPaths,
    cols: params.cols ?? 3,
    rows: params.rows ?? 2,
  });
  return `${convertFileSrc(path)}?t=${Date.now()}`;
}

export async function restorePrevSpriteSheet(
  petId: string,
  actionId: string
): Promise<string> {
  const path = await invoke<string>("restore_prev_sprite_sheet", {
    petId,
    actionId,
  });
  return `${convertFileSrc(path)}?t=${Date.now()}`;
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>("check_ffmpeg_available");
  } catch {
    return false;
  }
}

export interface LocalAiProviderInfo {
  id: string;
  name: string;
  command: string;
  path: string;
  available: boolean;
  supports_image: boolean;
}

export async function detectLocalAiProviders(): Promise<LocalAiProviderInfo[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await invoke<LocalAiProviderInfo[]>("detect_local_ai_providers");
  } catch {
    return [];
  }
}

export async function runLocalAiPrompt(
  provider: string,
  prompt: string,
  imagePaths?: string[]
): Promise<{ provider: string; output: string }> {
  if (!isTauriRuntime()) {
    throw new Error("本地 AI CLI 桥接需要在 Tauri 桌面端中运行");
  }
  return await invoke<{ provider: string; output: string }>("run_local_ai_prompt", {
    provider,
    prompt,
    imagePaths: imagePaths ?? [],
  });
}

export async function startMobileUploadServer(): Promise<{ url: string; token: string }> {
  if (!isTauriRuntime()) {
    throw new Error("手机扫码局域网传图需要在 Tauri 桌面端中使用");
  }
  return await invoke<{ url: string; token: string }>("start_mobile_upload_server");
}

export async function stopMobileUploadServer(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("stop_mobile_upload_server");
  } catch {
    // ignore
  }
}

function extractFilenameFromAssetUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("data:")) return url;
  const clean = url.split("?")[0];
  const decoded = decodeURIComponent(clean);
  const segs = decoded.split(/[\\/]/);
  return segs[segs.length - 1] || undefined;
}

function toPortablePetJson(pet: PetProfile): string {
  const portable: PetProfile = {
    ...pet,
    isBuiltin: false,
    anchors: {
      sitting: extractFilenameFromAssetUrl(pet.anchors.sitting),
      lying: extractFilenameFromAssetUrl(pet.anchors.lying),
      sleeping: extractFilenameFromAssetUrl(pet.anchors.sleeping),
    },
    spriteSheets: Object.fromEntries(
      Object.entries(pet.spriteSheets ?? {})
        .map(([k, v]) => [k, { ...v, url: extractFilenameFromAssetUrl(v.url) ?? v.url }])
    ),
    animImages: Object.fromEntries(
      Object.entries(pet.animImages ?? {})
        .map(([k, v]) => [k, extractFilenameFromAssetUrl(v) ?? v])
    ),
    actionImages: Object.fromEntries(
      Object.entries(pet.actionImages ?? {})
        .map(([k, v]) => [k, extractFilenameFromAssetUrl(v) ?? v])
    ),
    clips: Object.fromEntries(
      Object.entries(pet.clips ?? {})
        .map(([k, v]) => [k, extractFilenameFromAssetUrl(v) ?? v])
    ),
  };
  return JSON.stringify(portable, null, 2);
}

function resolveImportedUrl(petDir: string, value?: string): string | undefined {
  if (!value) return undefined;
  if (value.startsWith("data:") || value.startsWith("http://") || value.startsWith("https://")) {
    return value;
  }
  const sep = petDir.includes("\\") ? "\\" : "/";
  const fullPath = `${petDir.replace(/[\\/]+$/, "")}${sep}${value}`;
  return convertFileSrc(fullPath);
}

export async function exportPetToZip(pet: PetProfile): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("整宠打包导出需要在桌面端运行");
  }
  const safeName = pet.name.replace(/[\\/:*?"<>|]/g, "_") || "minijo_pet";
  const dest = await saveDialog({
    title: `导出「${pet.name}」`,
    defaultPath: `${safeName}.minijo.zip`,
    filters: [{ name: "jo仔宠物包", extensions: ["zip"] }],
  });
  if (!dest) return null;

  const petMetaJson = toPortablePetJson(pet);
  return await invoke<string>("export_pet_bundle", {
    petId: pet.id,
    petMetaJson,
    destZipPath: dest,
  });
}

export async function importPetFromZip(): Promise<PetProfile | null> {
  if (!isTauriRuntime()) {
    throw new Error("导入宠物包需要在桌面端运行");
  }
  const selected = await openDialog({
    title: "选择要导入的 jo仔 宠物包 (.zip)",
    multiple: false,
    filters: [{ name: "jo仔宠物包", extensions: ["zip"] }],
  });
  if (!selected || Array.isArray(selected)) return null;

  const res = await invoke<{
    pet_id: string;
    pet_dir: string;
    pet_meta_json: string;
  }>("import_pet_bundle", { zipPath: selected });

  const raw = JSON.parse(res.pet_meta_json) as PetProfile;
  const dir = res.pet_dir;

  const hydrated: PetProfile = {
    ...raw,
    id: res.pet_id,
    isBuiltin: false,
    createdAt: Date.now(),
    anchors: {
      sitting: resolveImportedUrl(dir, raw.anchors?.sitting),
      lying: resolveImportedUrl(dir, raw.anchors?.lying),
      sleeping: resolveImportedUrl(dir, raw.anchors?.sleeping),
    },
    spriteSheets: Object.fromEntries(
      Object.entries(raw.spriteSheets ?? {}).map(([k, v]) => [
        k,
        { ...v, url: resolveImportedUrl(dir, v.url) ?? v.url },
      ])
    ),
    animImages: Object.fromEntries(
      Object.entries(raw.animImages ?? {}).map(([k, v]) => [
        k,
        resolveImportedUrl(dir, v) ?? v,
      ])
    ),
    actionImages: Object.fromEntries(
      Object.entries(raw.actionImages ?? {}).map(([k, v]) => [
        k,
        resolveImportedUrl(dir, v) ?? v,
      ])
    ),
    clips: Object.fromEntries(
      Object.entries(raw.clips ?? {}).map(([k, v]) => [
        k,
        resolveImportedUrl(dir, v) ?? v,
      ])
    ),
    offlineReady: true,
  };
  return hydrated;
}

export async function savePetAsset(
  petId: string,
  filename: string,
  base64Data: string
): Promise<{ path: string; assetUrl: string; bytes: number }> {
  if (!isTauriRuntime()) {
    return { path: filename, assetUrl: base64Data, bytes: base64Data.length };
  }
  const res = await invoke<{ path: string; bytes: number }>("save_pet_asset", {
    petId,
    filename,
    base64Data,
  });
  return {
    path: res.path,
    assetUrl: convertFileSrc(res.path),
    bytes: res.bytes,
  };
}

export async function processGreenscreenToSbs(
  petId: string,
  inputFilename: string,
  outputFilename: string
): Promise<{ outputPath: string; assetUrl: string }> {
  const res = await invoke<{ output_path: string; success: boolean; message: string }>(
    "process_greenscreen_to_sbs",
    {
      petId,
      inputFilename,
      outputFilename,
    }
  );
  return {
    outputPath: res.output_path,
    assetUrl: convertFileSrc(res.output_path),
  };
}

export async function savePetsManifest(jsonContent: string): Promise<void> {
  localStorage.setItem("minijo_manifest_v1", jsonContent);
  if (!isTauriRuntime()) return;
  try {
    await invoke("save_pets_manifest", { jsonContent });
  } catch {
    // fallback already saved in localStorage
  }
}

export async function loadPetsManifest(): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      const content = await invoke<string | null>("load_pets_manifest");
      if (content) return content;
    } catch {
      // fallback to localStorage
    }
  }
  return localStorage.getItem("minijo_manifest_v1");
}

export async function deleteCachedPet(petId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("delete_cached_pet", { petId });
  } catch {
    // ignore
  }
}

export async function broadcastEvent<T>(eventName: string, payload: T): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await emit(eventName, payload);
      return;
    } catch {
      // ignore
    }
  }
  window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
}

export async function subscribeEvent<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    const unlisten: UnlistenFn = await listen<T>(eventName, (event) => {
      handler(event.payload);
    });
    return () => unlisten();
  }
  const listener = (e: Event) => handler((e as CustomEvent<T>).detail);
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
}
