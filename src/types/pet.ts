export type PetPosture = "sitting" | "lying" | "sleeping";

export type PetSpecies = "cat" | "dog" | "kid" | "other";
export type RenderStyle = "realistic" | "chibi";

export type PetActionId =
  // Base postures (3)
  | "idle_sit"
  | "idle_lie"
  | "idle_sleep"
  // Shared & intimate interactions
  | "wave"
  | "head_pat"
  | "head_tilt"
  | "slow_blink"
  | "head_bump"
  | "lean_in"
  | "belly_up"
  // Daily cozy habits
  | "stretch"
  | "yawn"
  | "groom"
  | "knead"
  | "chin_rest"
  | "shake_off"
  | "eat"
  // Office & playful tricks
  | "typing"
  | "gaming"
  | "peek_screen"
  | "chase_tail"
  | "pounce"
  | "zoomies"
  | "happy_wiggle"
  | "startle"
  | "play_bow"
  | "dangle"
  | "drag_left"
  | "drag_right"
  // Dog-exclusive tricks
  | "give_paw"
  | "fetch_ball"
  | "ear_perk"
  // Kid-exclusive adorable tricks
  | "finger_heart"
  | "clap_hands"
  | "ask_hug"
  | "puff_cheeks"
  | "happy_spin"
  | "drawing"
  | "drink_milk"
  | "cool_shades"
  | "cheer_jump";

export type TransitionId =
  | "sit_to_lie"
  | "lie_to_sit"
  | "lie_to_sleep"
  | "sleep_to_lie";

export type ClipId = PetActionId | TransitionId;

export interface ActionCatalogItem {
  id: PetActionId;
  name: string;
  kidName?: string;
  englishName: string;
  description: string;
  kidDescription?: string;
  requiredPosture: PetPosture;
  endPosture: PetPosture;
  durationMs: number;
  isLoop: boolean;
  category: "base" | "interact" | "cozy" | "play";
  species: PetSpecies[];
  imagePrompt: string;
  videoPrompt: string;
}

export interface PetAnchorImages {
  sitting?: string;
  lying?: string;
  sleeping?: string;
}

export interface PetVideoClips {
  [clipId: string]: string; // local cached SBS alpha MP4 path or asset URL
}

export interface PetActionImages {
  [actionId: string]: string; // local cached transparent PNG per action
}

export interface SpriteSheetEntry {
  url: string;
  cols: number; // e.g. 3 for 3x2 (6 frames), 4 for 4x4 (16 frames)
  rows: number; // e.g. 2 or 4
}

export interface PetSpriteSheets {
  [actionId: string]: SpriteSheetEntry;
}

export interface PetProfile {
  id: string;
  name: string;
  species: PetSpecies;
  style?: RenderStyle;
  breed: string;
  personality: string;
  createdAt: number;
  isBuiltin?: boolean;
  palette?: {
    primary: string;
    secondary: string;
    belly: string;
    earInner: string;
    nose: string;
    eye: string;
    collar: string;
  };
  referencePhotos: string[];
  anchors: PetAnchorImages;
  /** Per-action transparent animated WebP or transparent GIF (converted from video or imported) */
  animImages?: Record<string, string>;
  /** Per-action multi-frame transparent PNG sprite sheets (3x2 = 6 frames or 4x4 = 16 frames) */
  spriteSheets?: PetSpriteSheets;
  /** Per-action single transparent PNG illustrations */
  actionImages?: PetActionImages;
  /** Per-action SBS alpha MP4 video clips */
  clips: PetVideoClips;
  unlockedActions: PetActionId[];
  customBubbles?: string[];
  offlineReady: boolean;
}

export interface MiniJoSettings {
  localAiProvider: string; // "agy" | "codex" | "claude" | "ollama"
  geminiApiKey: string;
  imageModel: string;
  videoModel: string;
  activePetId: string;
  petScale: number; // 0.6 - 1.6
  petOpacity: number; // 0.2 - 1.0
  motionSpeed: number; // 0.3 - 2.0
  smoothBlend: boolean; // 60fps frame & action crossfade
  flipX: boolean;
  alwaysOnTop: boolean;
  clickThrough: boolean;
  autoIdleBehavior: boolean;
  typingCompanion: boolean;
  soundEnabled: boolean;
}

export interface FSMStep {
  clipId: ClipId;
  label: string;
  fromPosture: PetPosture;
  toPosture: PetPosture;
  durationMs: number;
  isLoop: boolean;
  isTransition: boolean;
}

export interface FSMStateSnapshot {
  currentPosture: PetPosture;
  activeStep: FSMStep;
  queue: FSMStep[];
  progress: number; // 0..1 within current step
  mood: number; // 0..100
  energy: number; // 0..100
  lastBubble?: string;
}
