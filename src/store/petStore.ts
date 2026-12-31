import { ALL_ACTION_IDS } from "../engine/stateMachine";
import { PetProfile, MiniJoSettings } from "../types/pet";
import {
  broadcastEvent,
  deleteCachedPet,
  loadPetsManifest,
  savePetsManifest,
} from "../services/tauriBridge";

export { ALL_ACTION_IDS };

export const BUILTIN_PETS: PetProfile[] = [
  {
    id: "builtin-jiazi",
    name: "夹子",
    species: "cat",
    breed: "橘白中华田园猫",
    personality: "粘人爱打招呼的工位监督员，最喜欢陪你敲键盘",
    createdAt: 1735400000000,
    isBuiltin: true,
    palette: {
      primary: "#f59e42",
      secondary: "#d97724",
      belly: "#fff7ed",
      earInner: "#fda4af",
      nose: "#fb7185",
      eye: "#1c1917",
      collar: "#ef4444",
    },
    referencePhotos: [],
    anchors: {},
    clips: {},
    unlockedActions: [...ALL_ACTION_IDS],
    offlineReady: true,
  },
];

export const DEFAULT_SETTINGS: MiniJoSettings = {
  localAiProvider: "agy",
  geminiApiKey: "",
  imageModel: "gemini-nano-banana-3",
  videoModel: "gemini-omni-1.2-flash",
  activePetId: "builtin-jiazi",
  petScale: 1.0,
  petOpacity: 1.0,
  motionSpeed: 1.0,
  smoothBlend: true,
  flipX: false,
  alwaysOnTop: true,
  clickThrough: true,
  autoIdleBehavior: true,
  typingCompanion: true,
  soundEnabled: false,
};

export interface PersistedState {
  pets: PetProfile[];
  settings: MiniJoSettings;
}

export async function loadPersistedState(): Promise<PersistedState> {
  try {
    const raw = await loadPetsManifest();
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const customPets = (parsed.pets ?? [])
        .filter((p) => !p.isBuiltin)
        .map((p) => ({ ...p, unlockedActions: [...ALL_ACTION_IDS] }));
      const mergedBuiltins = BUILTIN_PETS.map((bp) => {
        const saved = (parsed.pets ?? []).find((p) => p.id === bp.id);
        return saved
          ? { ...bp, ...saved, isBuiltin: true, unlockedActions: [...ALL_ACTION_IDS] }
          : bp;
      });
      const pets = [...mergedBuiltins, ...customPets];
      const settings: MiniJoSettings = {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      };
      if (!pets.some((p) => p.id === settings.activePetId)) {
        settings.activePetId = pets[0].id;
      }
      return { pets, settings };
    }
  } catch {
    // ignore corrupted storage
  }
  return {
    pets: BUILTIN_PETS,
    settings: DEFAULT_SETTINGS,
  };
}

export async function persistState(state: PersistedState): Promise<void> {
  const serialized = JSON.stringify(state, null, 2);
  await savePetsManifest(serialized);
  await broadcastEvent("minijo:state-updated", state);
}

export async function removePet(state: PersistedState, petId: string): Promise<PersistedState> {
  const target = state.pets.find((p) => p.id === petId);
  if (!target || target.isBuiltin) return state;
  await deleteCachedPet(petId);
  const nextPets = state.pets.filter((p) => p.id !== petId);
  const nextSettings = {
    ...state.settings,
    activePetId:
      state.settings.activePetId === petId ? nextPets[0].id : state.settings.activePetId,
  };
  const next = { pets: nextPets, settings: nextSettings };
  await persistState(next);
  return next;
}
