import { PetProfile } from "../types/pet";
import { runLocalAiPrompt, savePetAsset } from "./tauriBridge";

export interface LocalAiPetAnalysis {
  breed: string;
  personality: string;
  palette: NonNullable<PetProfile["palette"]>;
  customBubbles: string[];
}

/**
 * Uses a locally installed AI CLI (Antigravity `agy`, Codex `codex`, Claude `claude`)
 * to inspect uploaded pet photos without requiring a separate API key:
 * - Recognizes breed & markings
 * - Extracts a 7-color fur/eye/collar palette for accurate procedural rendering
 * - Writes custom playful desktop speech bubbles matching the pet's personality
 */
export async function analyzePetWithLocalAi(params: {
  provider: string;
  petId: string;
  petName: string;
  species: string;
  referencePhotos: string[];
}): Promise<LocalAiPetAnalysis> {
  const { provider, petId, petName, species, referencePhotos } = params;

  // Save uploaded reference photos to local disk so local AI CLIs can inspect them
  const savedPaths: string[] = [];
  for (let i = 0; i < Math.min(3, referencePhotos.length); i++) {
    const res = await savePetAsset(petId, `ref_${i}.png`, referencePhotos[i]);
    savedPaths.push(res.path);
  }

  const prompt = `你是一个桌面宠物角色设计师。请根据上传的宠物照片（昵称：${petName}，物种：${species}），严格只输出一个合法 JSON 对象（不要任何 Markdown 代码块或多余文字），格式如下：
{
  "breed": "简短精准的品种与花纹描述（12字以内）",
  "personality": "一句话可爱性格设定（25字以内）",
  "palette": {
    "primary": "#主毛色hex",
    "secondary": "#较深花纹或阴影毛色hex",
    "belly": "#肚皮或嘴周浅色毛hex",
    "earInner": "#内耳粉色hex",
    "nose": "#鼻子颜色hex",
    "eye": "#瞳色hex",
    "collar": "#项圈颜色hex"
  },
  "customBubbles": ["5句简短可爱的桌面互动台词，每句不超过12字"]
}`;

  const result = await runLocalAiPrompt(provider, prompt, savedPaths);
  const raw = result.output.trim();

  // Extract JSON object even if the CLI printed extra framing text
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`本地 AI (${provider}) 返回内容未包含有效 JSON：${raw.slice(0, 180)}`);
  }

  const parsed = JSON.parse(raw.slice(start, end + 1)) as Partial<LocalAiPetAnalysis>;
  return {
    breed: parsed.breed || "专属可爱萌宠",
    personality: parsed.personality || "粘人又乖巧的桌面陪伴小搭子",
    palette: {
      primary: parsed.palette?.primary || "#f59e42",
      secondary: parsed.palette?.secondary || "#d97724",
      belly: parsed.palette?.belly || "#fff7ed",
      earInner: parsed.palette?.earInner || "#fda4af",
      nose: parsed.palette?.nose || "#fb7185",
      eye: parsed.palette?.eye || "#1c1917",
      collar: parsed.palette?.collar || "#ef4444",
    },
    customBubbles:
      Array.isArray(parsed.customBubbles) && parsed.customBubbles.length > 0
        ? parsed.customBubbles.map(String)
        : ["嗨！今天也要开心呀~", "摸摸头♥", "陪你一起工作！"],
  };
}
