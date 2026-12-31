import { GoogleGenAI } from "@google/genai";
import {
  ACTION_MAP,
  getActionPromptForSpecies,
  POSTURE_TRANSITIONS,
} from "../engine/stateMachine";
import {
  ClipId,
  PetActionId,
  PetAnchorImages,
  PetPosture,
  PetSpecies,
  RenderStyle,
} from "../types/pet";
import {
  convertVideoToTransparentAnim,
  isTauriRuntime,
  savePetAsset,
} from "./tauriBridge";

export interface GenerationProgress {
  stage: string;
  percent: number;
  detail: string;
}

function buildAnchorPrompt(
  posture: PetPosture,
  species: PetSpecies,
  style: RenderStyle
): string {
  const actionId: PetActionId =
    posture === "sitting" ? "idle_sit" : posture === "lying" ? "idle_lie" : "idle_sleep";
  return getActionPromptForSpecies(actionId, species, "image", style);
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: "image/png", base64: dataUrl };
}

/**
 * Composites a transparent PNG anchor image onto a solid #00FF00 chroma green studio frame
 * so Gemini Omni 1.2 Flash generates clean green-screen motion clips for ffmpeg alpha extraction.
 */
async function compositeOnGreenScreen(imageSrc: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 768;
      canvas.height = 432; // 16:9 clean frame
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#00FF00";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const targetH = 340;
      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
      const targetW = targetH * ratio;
      ctx.drawImage(
        img,
        (canvas.width - targetW) / 2,
        (canvas.height - targetH) / 2 + 12,
        targetW,
        targetH
      );
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Failed to load anchor image for green-screen composite"));
    img.src = imageSrc;
  });
}

/**
 * Step 1: Generate 3 transparent PNG anchor poses (sitting / lying / sleeping)
 * using Gemini Nano Banana 3 (v1beta native alpha transparency).
 */
export async function generatePetAnchorPoses(params: {
  apiKey: string;
  imageModel: string;
  petId: string;
  petName: string;
  species: PetSpecies;
  style?: RenderStyle;
  breed: string;
  referencePhotos: string[];
  onProgress?: (p: GenerationProgress) => void;
}): Promise<PetAnchorImages> {
  const {
    apiKey,
    imageModel,
    petId,
    petName,
    species,
    style = "realistic",
    breed,
    referencePhotos,
    onProgress,
  } = params;
  if (!apiKey.trim()) {
    throw new Error("请先在设置中填写 Gemini API Key");
  }
  if (referencePhotos.length === 0) {
    throw new Error("请至少上传 1 张照片");
  }

  const ai = new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { apiVersion: "v1beta", timeout: 300_000 },
  });

  const photoParts = referencePhotos.slice(0, 5).map((url) => {
    const { mimeType, base64 } = parseDataUrl(url);
    return {
      type: "image" as const,
      mime_type: mimeType,
      data: base64,
    };
  });

  const anchors: PetAnchorImages = {};
  let sittingAnchorBase64: string | null = null;
  const postures: PetPosture[] = ["sitting", "lying", "sleeping"];

  for (let i = 0; i < postures.length; i++) {
    const posture = postures[i];
    const postureName = posture === "sitting" ? "端坐" : posture === "lying" ? "趴着" : "打盹";
    onProgress?.({
      stage: `生成高还原锚点 (${i + 1}/3)`,
      percent: Math.round(((i + 0.2) / 3) * 100),
      detail: `正在使用 ${imageModel} (high fidelity) 为「${petName}」生成透明背景「${postureName}」锚点图…`,
    });

    const basePrompt = buildAnchorPrompt(posture, species, style);
    const promptText = `Subject: ${species} (${breed || "subject"}) named ${petName}. ${basePrompt}`;

    // Dual-reference consistency lock: include generated sitting anchor alongside original photos for lying/sleeping
    const inputParts = [
      ...photoParts,
      ...(sittingAnchorBase64
        ? [{ type: "image" as const, mime_type: "image/png", data: sittingAnchorBase64 }]
        : []),
      { type: "text" as const, text: promptText },
    ];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction: any = await (ai as any).interactions.create({
      model: imageModel || "gemini-nano-banana-3",
      input: inputParts,
      response_modalities: ["text", "image"],
      generation_config: { thinking_level: "high" },
      response_format: {
        type: "image",
        background: "transparent",
        mime_type: "image/png",
        aspect_ratio: "1:1",
        image_size: "1K",
      },
    });

    const b64: string | undefined = interaction?.output_image?.data;
    if (!b64) {
      throw new Error(`模型未返回「${postureName}」姿势图像，请检查 API Key 权限或稍后重试`);
    }
    if (posture === "sitting") {
      sittingAnchorBase64 = b64;
    }

    const dataUrl = `data:image/png;base64,${b64}`;
    const saved = await savePetAsset(petId, `anchor_${posture}.png`, dataUrl);
    anchors[posture] = isTauriRuntime() ? saved.assetUrl : dataUrl;

    onProgress?.({
      stage: `完成锚点图 (${i + 1}/3)`,
      percent: Math.round(((i + 1) / 3) * 100),
      detail: `「${postureName}」透明锚点图已保存到本地离线缓存`,
    });
  }

  return anchors;
}

/**
 * Step 2: Generate a seamless first-and-last-frame motion clip with Gemini Omni 1.2 Flash
 * and convert its green screen into a cross-platform SBS Alpha MP4 via local ffmpeg.
 */
export async function generateActionVideoClip(params: {
  apiKey: string;
  videoModel: string;
  petId: string;
  species?: "cat" | "dog" | "kid" | "other";
  clipId: ClipId;
  anchors: PetAnchorImages;
  onProgress?: (p: GenerationProgress) => void;
}): Promise<string> {
  const { apiKey, videoModel, petId, species = "cat", clipId, anchors, onProgress } = params;
  if (!apiKey.trim()) {
    throw new Error("请先配置 Gemini API Key");
  }

  // Resolve start & end postures for first-frame / last-frame keyframe interpolation
  const transition = POSTURE_TRANSITIONS.find((t) => t.id === clipId);
  const action = ACTION_MAP[clipId as PetActionId];

  const startPosture: PetPosture = transition
    ? transition.from
    : action?.requiredPosture ?? "sitting";
  const endPosture: PetPosture = transition
    ? transition.to
    : action?.endPosture ?? "sitting";

  const startAnchor = anchors[startPosture] ?? anchors.sitting;
  const endAnchor = anchors[endPosture] ?? startAnchor;
  if (!startAnchor || !endAnchor) {
    throw new Error("请先生成宠物标准锚点图（坐/趴/睡），再生成动作视频");
  }

  onProgress?.({
    stage: "准备首尾帧绿幕锚点",
    percent: 15,
    detail: `正在将「${startPosture} → ${endPosture}」锚点图合成绿幕首尾帧…`,
  });

  const firstFrameGreen = await compositeOnGreenScreen(startAnchor);
  const lastFrameGreen =
    startAnchor === endAnchor ? firstFrameGreen : await compositeOnGreenScreen(endAnchor);

  const f1 = parseDataUrl(firstFrameGreen);
  const f2 = parseDataUrl(lastFrameGreen);

  const motionDesc = transition
    ? `Smooth natural motion transitioning from ${transition.from} to ${transition.to}, keeping the character centered on a solid #00FF00 chroma green background, static locked camera.`
    : getActionPromptForSpecies(action.id, species, "video");

  const fullPrompt = `${motionDesc} Use the first image as the starting frame and the second image as the final frame.`;

  onProgress?.({
    stage: "AI 视频生成中",
    percent: 45,
    detail: `正在调用 ${videoModel} 生成首尾帧衔接动作视频（约需 20–60 秒）…`,
  });

  const ai = new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { apiVersion: "v1", timeout: 600_000 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const interaction: any = await (ai as any).interactions.create({
    model: videoModel || "gemini-omni-1.2-flash",
    input: [
      { type: "image", mime_type: f1.mimeType, data: f1.base64 },
      { type: "image", mime_type: f2.mimeType, data: f2.base64 },
      { type: "text", text: fullPrompt },
    ],
    response_format: {
      type: "video",
      delivery: "uri",
      aspect_ratio: "16:9",
      duration: "4s",
      resolution: "720p",
    },
  });

  const videoUri: string | undefined =
    interaction?.output_video?.uri ??
    interaction?.steps
      ?.flatMap((s: { content?: Array<{ type: string; uri?: string }> }) => s.content ?? [])
      ?.find((c: { type: string; uri?: string }) => c.type === "video")?.uri;

  if (!videoUri) {
    throw new Error("视频模型未返回有效视频 URI，请检查账号权限或配额");
  }

  onProgress?.({
    stage: "下载并抠图转码",
    percent: 75,
    detail: "正在下载 AI 视频并调用本地 ffmpeg 生成跨平台透明通道素材…",
  });

  const dlUrl = videoUri.includes("?")
    ? `${videoUri}&alt=media&key=${encodeURIComponent(apiKey.trim())}`
    : `${videoUri}?alt=media&key=${encodeURIComponent(apiKey.trim())}`;

  const resp = await fetch(dlUrl);
  if (!resp.ok) {
    throw new Error(`下载生成的视频失败 (HTTP ${resp.status})`);
  }
  const blob = await resp.blob();
  const rawBase64 = await blobToBase64(blob);

  if (isTauriRuntime()) {
    const rawFile = `raw_${clipId}.mp4`;
    await savePetAsset(petId, rawFile, rawBase64);
    const converted = await convertVideoToTransparentAnim({
      petId,
      actionId: clipId,
      inputFilename: rawFile,
      chromaColor: "0x00FF00",
      format: "webp",
    });
    onProgress?.({
      stage: "透明动图缓存完成",
      percent: 100,
      detail: "已转换为跨平台透明动态 WebP 并离线缓存，极低内存播放！",
    });
    return converted.assetUrl;
  }

  onProgress?.({
    stage: "完成",
    percent: 100,
    detail: "视频已就绪（桌面端 Tauri 运行时将自动通过 ffmpeg 转透明通道）",
  });
  return rawBase64;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
