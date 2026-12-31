import { FSMStateSnapshot, PetProfile } from "../types/pet";

interface PoseRig {
  offsetX: number;
  offsetY: number;
  wholeRot: number;
  wholeScale: number;
  bodyY: number;
  bodyRx: number;
  bodyRy: number;
  headX: number;
  headY: number;
  headTilt: number;
  earPerk: number;
  eyeOpen: number;
  happyEyes: boolean;
  wideEyes: boolean;
  mouthOpen: number;
  leftPawX: number;
  leftPawY: number;
  leftPawLift: number;
  rightPawX: number;
  rightPawY: number;
  rightPawLift: number;
  tailSway: number;
  tailCurl: number;
  tailPuff: number;
  blush: number;
  bellyShow: boolean;
}

const SITTING_POSE: PoseRig = {
  offsetX: 0,
  offsetY: 0,
  wholeRot: 0,
  wholeScale: 1,
  bodyY: 205,
  bodyRx: 52,
  bodyRy: 62,
  headX: 160,
  headY: 132,
  headTilt: 0,
  earPerk: 0.9,
  eyeOpen: 1,
  happyEyes: false,
  wideEyes: false,
  mouthOpen: 0,
  leftPawX: 136,
  leftPawY: 256,
  leftPawLift: 0,
  rightPawX: 184,
  rightPawY: 256,
  rightPawLift: 0,
  tailSway: 0,
  tailCurl: 0.15,
  tailPuff: 0,
  blush: 0.25,
  bellyShow: false,
};

const LYING_POSE: PoseRig = {
  ...SITTING_POSE,
  bodyY: 226,
  bodyRx: 74,
  bodyRy: 40,
  headX: 152,
  headY: 186,
  headTilt: -0.05,
  earPerk: 0.7,
  eyeOpen: 0.88,
  leftPawX: 112,
  leftPawY: 258,
  rightPawX: 168,
  rightPawY: 260,
  tailCurl: 0.55,
  blush: 0.2,
};

const SLEEPING_POSE: PoseRig = {
  ...SITTING_POSE,
  bodyY: 232,
  bodyRx: 76,
  bodyRy: 38,
  headX: 146,
  headY: 212,
  headTilt: -0.22,
  earPerk: 0.3,
  eyeOpen: 0,
  leftPawX: 122,
  leftPawY: 256,
  rightPawX: 156,
  rightPawY: 258,
  tailCurl: 1,
  blush: 0.35,
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerpRig(a: PoseRig, b: PoseRig, rawT: number): PoseRig {
  const t = easeInOutCubic(Math.min(1, Math.max(0, rawT)));
  return {
    offsetX: lerp(a.offsetX, b.offsetX, t),
    offsetY: lerp(a.offsetY, b.offsetY, t),
    wholeRot: lerp(a.wholeRot, b.wholeRot, t),
    wholeScale: lerp(a.wholeScale, b.wholeScale, t),
    bodyY: lerp(a.bodyY, b.bodyY, t),
    bodyRx: lerp(a.bodyRx, b.bodyRx, t),
    bodyRy: lerp(a.bodyRy, b.bodyRy, t),
    headX: lerp(a.headX, b.headX, t),
    headY: lerp(a.headY, b.headY, t),
    headTilt: lerp(a.headTilt, b.headTilt, t),
    earPerk: lerp(a.earPerk, b.earPerk, t),
    eyeOpen: lerp(a.eyeOpen, b.eyeOpen, t),
    happyEyes: false,
    wideEyes: false,
    mouthOpen: lerp(a.mouthOpen, b.mouthOpen, t),
    leftPawX: lerp(a.leftPawX, b.leftPawX, t),
    leftPawY: lerp(a.leftPawY, b.leftPawY, t),
    leftPawLift: lerp(a.leftPawLift, b.leftPawLift, t),
    rightPawX: lerp(a.rightPawX, b.rightPawX, t),
    rightPawY: lerp(a.rightPawY, b.rightPawY, t),
    rightPawLift: lerp(a.rightPawLift, b.rightPawLift, t),
    tailSway: lerp(a.tailSway, b.tailSway, t),
    tailCurl: lerp(a.tailCurl, b.tailCurl, t),
    tailPuff: lerp(a.tailPuff, b.tailPuff, t),
    blush: lerp(a.blush, b.blush, t),
    bellyShow: false,
  };
}

function resolveRig(snapshot: FSMStateSnapshot, timeSec: number): PoseRig {
  const { activeStep, progress } = snapshot;
  const clip = activeStep.clipId;
  const breath = Math.sin(timeSec * 2.4);
  const blink = Math.sin(timeSec * 1.1) > 0.965 ? 0.08 : 1;
  const env = Math.sin(Math.min(1, progress) * Math.PI);

  let rig: PoseRig = { ...SITTING_POSE };

  switch (clip) {
    case "sit_to_lie":
      return lerpRig(SITTING_POSE, LYING_POSE, progress);
    case "lie_to_sit":
      return lerpRig(LYING_POSE, SITTING_POSE, progress);
    case "lie_to_sleep":
      return lerpRig(LYING_POSE, SLEEPING_POSE, progress);
    case "sleep_to_lie":
      return lerpRig(SLEEPING_POSE, LYING_POSE, progress);

    case "idle_lie":
      rig = { ...LYING_POSE };
      rig.bodyRy += breath * 1.8;
      rig.headY += breath * 1.2;
      rig.eyeOpen *= blink;
      rig.tailSway = Math.sin(timeSec * 1.7) * 0.4;
      break;

    case "idle_sleep":
      rig = { ...SLEEPING_POSE };
      rig.bodyRy += Math.sin(timeSec * 1.5) * 2.6;
      rig.headY += Math.sin(timeSec * 1.5) * 1.5;
      rig.tailSway = Math.sin(timeSec * 0.8) * 0.12;
      break;

    case "wave": {
      const waveOsc = Math.sin(progress * Math.PI * 5);
      rig.rightPawLift = env;
      rig.rightPawX = 196 + waveOsc * 12 * env;
      rig.rightPawY = 256 - env * 92;
      rig.headTilt = 0.14 * env + waveOsc * 0.05 * env;
      rig.happyEyes = env > 0.35;
      rig.blush = 0.55;
      rig.tailSway = Math.sin(timeSec * 6) * 0.8;
      break;
    }

    case "head_pat": {
      const nuzzle = Math.sin(progress * Math.PI * 4) * 5 * env;
      rig.headY += 6 * env;
      rig.headX += nuzzle;
      rig.headTilt = Math.sin(progress * Math.PI * 4) * 0.14 * env;
      rig.earPerk = 0.45;
      rig.happyEyes = true;
      rig.blush = 0.85;
      rig.tailSway = Math.sin(timeSec * 7) * 0.9;
      break;
    }

    case "head_tilt":
      rig.headTilt = 0.38 * env;
      rig.earPerk = 1;
      rig.wideEyes = env > 0.25;
      rig.tailSway = Math.sin(timeSec * 3) * 0.45;
      break;

    case "slow_blink": {
      const closePhase = Math.sin(progress * Math.PI);
      rig.eyeOpen = Math.max(0.05, 1 - closePhase * 1.15);
      rig.headTilt = 0.07 * closePhase;
      rig.blush = 0.55;
      rig.tailSway = Math.sin(timeSec * 1.8) * 0.35;
      break;
    }

    case "head_bump": {
      const bump = Math.abs(Math.sin(progress * Math.PI * 2));
      rig.headY += 14 * bump;
      rig.wholeScale = 1 + 0.09 * bump;
      rig.happyEyes = bump > 0.3;
      rig.earPerk = 0.55;
      rig.blush = 0.7;
      rig.tailSway = Math.sin(timeSec * 6) * 0.7;
      break;
    }

    case "lean_in":
      rig.wholeScale = 1 + 0.22 * env;
      rig.offsetY = 12 * env;
      rig.wideEyes = env > 0.2;
      rig.earPerk = 1;
      rig.headTilt = Math.sin(progress * Math.PI * 2) * 0.08;
      break;

    case "belly_up":
      rig = { ...LYING_POSE };
      rig.bellyShow = env > 0.18;
      rig.wholeRot = Math.sin(progress * Math.PI * 4) * 0.09 * env;
      rig.bodyRx = 72;
      rig.bodyRy = 46;
      rig.headY = 198;
      rig.headTilt = -0.18 * env;
      rig.happyEyes = true;
      rig.blush = 0.7;
      rig.leftPawX = 124;
      rig.leftPawY = 204 + Math.sin(timeSec * 10) * 6;
      rig.leftPawLift = 0.8;
      rig.rightPawX = 196;
      rig.rightPawY = 204 + Math.cos(timeSec * 10) * 6;
      rig.rightPawLift = 0.8;
      break;

    case "stretch":
      if (progress < 0.65) {
        const s = Math.sin((progress / 0.65) * Math.PI);
        rig = { ...LYING_POSE };
        rig.bodyRx += s * 20;
        rig.bodyRy -= s * 6;
        rig.bodyY -= s * 10;
        rig.headY -= s * 14;
        rig.leftPawX -= s * 34;
        rig.rightPawX -= s * 20;
        rig.happyEyes = s > 0.3;
      } else {
        rig = lerpRig(LYING_POSE, SITTING_POSE, (progress - 0.65) / 0.35);
      }
      break;

    case "yawn":
      if (progress < 0.6) {
        const y = Math.sin((progress / 0.6) * Math.PI);
        rig = { ...LYING_POSE };
        rig.mouthOpen = y;
        rig.eyeOpen = 1 - y * 0.95;
        rig.headTilt = -0.14 * y;
        rig.headY -= y * 5;
      } else {
        rig = lerpRig(LYING_POSE, SLEEPING_POSE, (progress - 0.6) / 0.4);
      }
      break;

    case "groom": {
      const wipe = Math.sin(progress * Math.PI * 6);
      rig.rightPawLift = env;
      rig.rightPawX = 174 + wipe * 8;
      rig.rightPawY = 148 + Math.abs(wipe) * 14;
      rig.headTilt = -0.15 * env + wipe * 0.06;
      rig.eyeOpen = 0.2;
      rig.blush = 0.4;
      break;
    }

    case "knead": {
      rig = { ...LYING_POSE };
      const k = Math.sin(timeSec * 8);
      rig.leftPawY = 252 - Math.max(0, k) * 12;
      rig.rightPawY = 252 - Math.max(0, -k) * 12;
      rig.bodyRy += Math.abs(k) * 2;
      rig.happyEyes = true;
      rig.blush = 0.6;
      rig.tailSway = Math.sin(timeSec * 3) * 0.4;
      break;
    }

    case "chin_rest":
      rig = { ...LYING_POSE };
      rig.headY = 216 + breath * 1.2;
      rig.headX = 148;
      rig.headTilt = -0.08;
      rig.eyeOpen = 0.55;
      rig.earPerk = 0.5;
      rig.leftPawX = 114;
      rig.rightPawX = 178;
      break;

    case "shake_off": {
      const shake = Math.sin(progress * Math.PI * 16) * env;
      rig.offsetX = shake * 10;
      rig.headTilt = shake * 0.26;
      rig.earPerk = 0.25;
      rig.eyeOpen = 0.1;
      rig.tailPuff = env * 0.6;
      rig.tailSway = shake * 1.4;
      break;
    }

    case "eat": {
      const chew = Math.abs(Math.sin(progress * Math.PI * 9));
      rig.headY += 16 + chew * 7;
      rig.headTilt = 0.12 - chew * 0.08;
      rig.mouthOpen = chew * 0.55;
      rig.happyEyes = progress > 0.15 && progress < 0.85;
      rig.blush = 0.6;
      rig.tailSway = Math.sin(timeSec * 5) * 0.7;
      break;
    }

    case "typing": {
      const tapL = Math.sin(timeSec * 22) > 0 ? -10 : 0;
      const tapR = Math.sin(timeSec * 22 + Math.PI) > 0 ? -10 : 0;
      rig.leftPawX = 138;
      rig.leftPawY = 236 + tapL;
      rig.rightPawX = 182;
      rig.rightPawY = 236 + tapR;
      rig.headY += 6 + Math.sin(timeSec * 11) * 2;
      rig.headTilt = Math.sin(timeSec * 5) * 0.06;
      rig.tailSway = Math.sin(timeSec * 4) * 0.5;
      break;
    }

    case "gaming": {
      const lean = Math.sin(timeSec * 9);
      rig.headX += lean * 8;
      rig.headTilt = lean * 0.14;
      rig.leftPawX = 136 + lean * 6;
      rig.leftPawY = 224 + Math.sin(timeSec * 18) * 3;
      rig.rightPawX = 184 + lean * 6;
      rig.rightPawY = 224 + Math.cos(timeSec * 18) * 3;
      rig.tailSway = Math.sin(timeSec * 8) * 0.85;
      break;
    }

    case "peek_screen": {
      rig = { ...LYING_POSE };
      const peek = Math.sin(progress * Math.PI);
      rig.offsetY = 34 * (1 - peek);
      rig.headY = 170 - peek * 22;
      rig.wideEyes = true;
      rig.earPerk = 1;
      rig.headTilt = Math.sin(progress * Math.PI * 3) * 0.12;
      break;
    }

    case "chase_tail": {
      const spin = progress * Math.PI * 4;
      rig.offsetX = Math.cos(spin) * 18 * env;
      rig.offsetY = Math.sin(spin) * 8 * env;
      rig.wholeRot = Math.sin(spin) * 0.25 * env;
      rig.headTilt = Math.cos(spin) * 0.3;
      rig.wideEyes = true;
      rig.tailSway = Math.sin(spin * 2) * 1.4;
      break;
    }

    case "pounce":
      if (progress < 0.45) {
        // Crouch and wiggle butt
        rig = { ...LYING_POSE };
        const w = Math.sin(progress * Math.PI * 10);
        rig.offsetX = w * 6;
        rig.bodyRy = 34;
        rig.headY = 196;
        rig.wideEyes = true;
      } else {
        const leap = Math.sin(((progress - 0.45) / 0.55) * Math.PI);
        rig.offsetY = -44 * leap;
        rig.bodyRy = 66;
        rig.leftPawY = 216 - leap * 26;
        rig.rightPawY = 216 - leap * 26;
        rig.leftPawLift = leap;
        rig.rightPawLift = leap;
        rig.wideEyes = true;
      }
      break;

    case "zoomies": {
      const dash = Math.sin(progress * Math.PI * 6);
      rig.offsetX = dash * 34 * env;
      rig.offsetY = -Math.abs(Math.sin(progress * Math.PI * 12)) * 22 * env;
      rig.wholeRot = dash * 0.18;
      rig.wideEyes = true;
      rig.earPerk = 0.4;
      rig.tailSway = -dash * 1.3;
      break;
    }

    case "happy_wiggle": {
      const wig = Math.sin(progress * Math.PI * 8);
      rig.wholeRot = wig * 0.14 * env;
      rig.offsetY = -Math.abs(wig) * 6 * env;
      rig.happyEyes = true;
      rig.blush = 0.7;
      rig.tailSway = wig * 1.2;
      break;
    }

    case "startle": {
      const hop = Math.sin(Math.min(1, progress * 1.6) * Math.PI);
      rig.offsetY = -48 * Math.max(0, hop);
      rig.wideEyes = progress < 0.7;
      rig.earPerk = 1;
      rig.tailPuff = Math.max(0, hop);
      rig.mouthOpen = Math.max(0, hop) * 0.6;
      break;
    }

    case "play_bow":
      rig.bodyY = 218;
      rig.bodyRx = 64;
      rig.bodyRy = 46;
      rig.headY = 176 + 10 * env;
      rig.leftPawX = 118;
      rig.leftPawY = 258;
      rig.rightPawX = 166;
      rig.rightPawY = 258;
      rig.tailSway = Math.sin(timeSec * 14) * 1.2;
      rig.happyEyes = true;
      break;

    case "dangle": {
      const swing = Math.sin(timeSec * 7) * 0.18;
      rig.wholeRot = swing;
      rig.offsetY = -18;
      rig.bodyRx = 44;
      rig.bodyRy = 74;
      rig.headY = 118;
      rig.leftPawX = 136 + Math.sin(timeSec * 9) * 8;
      rig.leftPawY = 246;
      rig.rightPawX = 184 + Math.cos(timeSec * 9) * 8;
      rig.rightPawY = 246;
      rig.wideEyes = true;
      rig.earPerk = 0.5;
      rig.tailSway = Math.sin(timeSec * 8) * 0.9;
      break;
    }

    case "drag_left":
    case "drag_right": {
      const dir = clip === "drag_right" ? 1 : -1;
      const stride = Math.sin(timeSec * 9);
      const bob = Math.abs(Math.sin(timeSec * 9)) * 9;
      rig.wholeRot = dir * 0.18 + stride * 0.04;
      rig.offsetX = dir * 7;
      rig.offsetY = -10 - bob;
      rig.headX = 160 + dir * 8;
      rig.headTilt = dir * 0.1;
      rig.leftPawX = 134 + stride * 18;
      rig.leftPawY = 248 - Math.max(0, stride) * 14;
      rig.rightPawX = 186 - stride * 18;
      rig.rightPawY = 248 - Math.max(0, -stride) * 14;
      rig.wideEyes = true;
      rig.earPerk = 0.35;
      rig.blush = 0.5;
      rig.tailSway = -dir * 1.0 + Math.sin(timeSec * 9) * 0.3;
      break;
    }

    case "give_paw":
      rig.rightPawLift = env;
      rig.rightPawX = 198 + env * 12;
      rig.rightPawY = 256 - env * 58;
      rig.happyEyes = env > 0.3;
      rig.tailSway = Math.sin(timeSec * 9) * 1.0;
      break;

    case "fetch_ball":
      rig.offsetY = -Math.abs(Math.sin(timeSec * 10)) * 10 * env;
      rig.wideEyes = true;
      rig.tailSway = Math.sin(timeSec * 14) * 1.2;
      break;

    case "ear_perk":
      rig.earPerk = 1;
      rig.headTilt = 0.18 * env;
      rig.wideEyes = true;
      break;

    case "finger_heart":
    case "ask_hug":
    case "cheer_jump": {
      const lift = env;
      rig.leftPawLift = lift;
      rig.rightPawLift = lift;
      rig.leftPawX = clip === "finger_heart" ? 142 : 104;
      rig.rightPawX = clip === "finger_heart" ? 178 : 216;
      rig.leftPawY = clip === "finger_heart" ? 78 : 162 - lift * 36;
      rig.rightPawY = clip === "finger_heart" ? 78 : 162 - lift * 36;
      if (clip === "cheer_jump") {
        rig.offsetY = -Math.abs(Math.sin(progress * Math.PI * 3)) * 32;
      }
      rig.happyEyes = true;
      rig.blush = 0.75;
      break;
    }

    case "clap_hands": {
      const clap = Math.abs(Math.sin(progress * Math.PI * 10));
      rig.leftPawX = 152 - clap * 18;
      rig.rightPawX = 168 + clap * 18;
      rig.leftPawY = 205;
      rig.rightPawY = 205;
      rig.happyEyes = true;
      rig.blush = 0.65;
      break;
    }

    case "puff_cheeks":
      rig.blush = 1;
      rig.headTilt = 0.1 * env;
      rig.wideEyes = true;
      break;

    case "happy_spin": {
      const spin = progress * Math.PI * 4;
      rig.offsetX = Math.cos(spin) * 16 * env;
      rig.wholeRot = Math.sin(spin) * 0.24 * env;
      rig.leftPawX = 104;
      rig.rightPawX = 216;
      rig.leftPawY = 186;
      rig.rightPawY = 186;
      rig.happyEyes = true;
      break;
    }

    case "drawing": {
      rig = { ...LYING_POSE };
      rig.headY = 194;
      rig.rightPawX = 168 + Math.sin(timeSec * 14) * 14;
      rig.rightPawY = 252 + Math.cos(timeSec * 14) * 5;
      break;
    }

    case "drink_milk":
      rig.leftPawX = 148;
      rig.rightPawX = 172;
      rig.leftPawY = 204;
      rig.rightPawY = 204;
      rig.happyEyes = env > 0.25;
      rig.blush = 0.6;
      break;

    case "cool_shades":
      rig.headTilt = -0.1 * env;
      rig.rightPawLift = env;
      rig.rightPawX = 198;
      rig.rightPawY = 176;
      break;

    default:
      rig.bodyRy += breath * 1.8;
      rig.headY += breath * 1.5;
      rig.eyeOpen *= blink;
      rig.tailSway = Math.sin(timeSec * 2.1) * 0.5;
      break;
  }

  return rig;
}

export function renderProceduralPet(
  ctx: CanvasRenderingContext2D,
  pet: PetProfile,
  snapshot: FSMStateSnapshot,
  timeSec: number,
  pointerNorm: { x: number; y: number } | null
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);

  const scale = w / 320;
  ctx.save();
  ctx.scale(scale, scale);

  const pal = pet.palette ?? {
    primary: "#f59e42",
    secondary: "#d97724",
    belly: "#fff7ed",
    earInner: "#fda4af",
    nose: "#fb7185",
    eye: "#1c1917",
    collar: "#ef4444",
  };

  const rig = resolveRig(snapshot, timeSec);
  const clip = snapshot.activeStep.clipId;

  // Contact shadow (smaller when jumping/dangling)
  const airFactor = Math.max(0.35, 1 + rig.offsetY / 90);
  ctx.save();
  const shadowGrad = ctx.createRadialGradient(
    160 + rig.offsetX,
    272,
    8,
    160 + rig.offsetX,
    272,
    rig.bodyRx * 1.15 * airFactor
  );
  shadowGrad.addColorStop(0, `rgba(28, 25, 23, ${0.24 * airFactor})`);
  shadowGrad.addColorStop(1, "rgba(28, 25, 23, 0)");
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(160 + rig.offsetX, 272, rig.bodyRx * 1.15 * airFactor, 15 * airFactor, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Whole-body transform (zoomies, wiggle, lean-in, dangle)
  ctx.save();
  ctx.translate(160 + rig.offsetX, 220 + rig.offsetY);
  ctx.rotate(rig.wholeRot);
  ctx.scale(rig.wholeScale, rig.wholeScale);
  ctx.translate(-160, -220);

  const isKid = pet.species === "kid";

  // Tail (skip for chibi kid)
  if (!isKid) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineWidth = 17 + rig.tailPuff * 11;
    ctx.strokeStyle = pal.secondary;
    ctx.beginPath();
    const tailBaseX = 160 + rig.bodyRx * 0.72;
    const tailBaseY = rig.bodyY + rig.bodyRy * 0.35;
    if (rig.tailCurl > 0.7) {
      ctx.moveTo(tailBaseX, tailBaseY);
      ctx.bezierCurveTo(tailBaseX + 26, tailBaseY + 10, 200, 276, 148 + rig.tailSway * 10, 262);
    } else {
      const tipX = tailBaseX + 34 + rig.tailSway * 22;
      const tipY = tailBaseY - 46 - Math.abs(rig.tailSway) * 8;
      ctx.moveTo(tailBaseX, tailBaseY);
      ctx.quadraticCurveTo(tailBaseX + 42, tailBaseY - 6, tipX, tipY);
    }
    ctx.stroke();
    ctx.lineWidth = 12 + rig.tailPuff * 8;
    ctx.strokeStyle = pal.primary;
    ctx.stroke();
    ctx.restore();
  }

  // Body (cute hoodie/outfit for chibi kid, fluffy body for pet)
  ctx.save();
  const bodyGrad = ctx.createLinearGradient(160, rig.bodyY - rig.bodyRy, 160, rig.bodyY + rig.bodyRy);
  bodyGrad.addColorStop(0, pal.primary);
  bodyGrad.addColorStop(1, pal.secondary);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(160, rig.bodyY, rig.bodyRx * (isKid ? 0.86 : 1), rig.bodyRy * (isKid ? 0.88 : 1), 0, 0, Math.PI * 2);
  ctx.fill();

  if (isKid) {
    // Cute hoodie pocket & collar
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.roundRect(140, rig.bodyY + 8, 40, 22, 10);
    ctx.fill();
    ctx.strokeStyle = pal.collar;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(160, rig.headY + 34, 24, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
  } else {
    // Belly patch (bigger when belly_up)
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(
      160,
      rig.bodyY + (rig.bellyShow ? 0 : rig.bodyRy * 0.14),
      rig.bodyRx * (rig.bellyShow ? 0.74 : 0.56),
      rig.bodyRy * (rig.bellyShow ? 0.76 : 0.66),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Collar & bell
    if (rig.tailCurl < 0.75 && !rig.bellyShow) {
      ctx.strokeStyle = pal.collar;
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(160, rig.headY + 34, 34, 0.25 * Math.PI, 0.75 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(160, rig.headY + 69, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  ctx.restore();

  // Head group
  ctx.save();
  ctx.translate(rig.headX, rig.headY);
  ctx.rotate(rig.headTilt);

  const isDog = pet.species === "dog";
  if (isKid) {
    // Cute chibi kid round ears & hair buns
    ctx.fillStyle = "#fde2c8";
    ctx.beginPath();
    ctx.arc(-47, 2, 10, 0, Math.PI * 2);
    ctx.arc(47, 2, 10, 0, Math.PI * 2);
    ctx.fill();
    // Hair back volume
    ctx.fillStyle = "#3f2e26";
    ctx.beginPath();
    ctx.ellipse(0, -8, 53, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cute top hair sprout / bun
    ctx.beginPath();
    ctx.arc(-34, -44, 15, 0, Math.PI * 2);
    ctx.arc(34, -44, 15, 0, Math.PI * 2);
    ctx.fill();
  } else if (isDog) {
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(side * 42, -16);
      ctx.rotate(side * (0.38 - rig.earPerk * 0.15));
      ctx.fillStyle = pal.secondary;
      ctx.beginPath();
      ctx.ellipse(0, 18, 17, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(side * 34, -30);
      ctx.rotate(side * (0.28 + (1 - rig.earPerk) * 0.35));
      ctx.fillStyle = pal.primary;
      ctx.beginPath();
      ctx.moveTo(-16, 16);
      ctx.quadraticCurveTo(0, -28, 16, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.earInner;
      ctx.beginPath();
      ctx.moveTo(-9, 13);
      ctx.quadraticCurveTo(0, -14, 9, 13);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  if (isKid) {
    ctx.fillStyle = "#fde6d2";
    ctx.beginPath();
    ctx.ellipse(0, 3, 46, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cute bangs
    ctx.fillStyle = "#3f2e26";
    ctx.beginPath();
    ctx.arc(0, -6, 47, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(22, -18, 0, -20);
    ctx.quadraticCurveTo(-22, -18, -45, -18);
    ctx.closePath();
    ctx.fill();
  } else {
    const headGrad = ctx.createRadialGradient(-10, -14, 8, 0, 0, 56);
    headGrad.addColorStop(0, pal.primary);
    headGrad.addColorStop(1, pal.secondary);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 50, 44, 0, 0, Math.PI * 2);
    ctx.fill();

    // White muzzle
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(0, 14, 24, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Forehead stripes
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    for (const offset of [-10, 0, 10]) {
      ctx.beginPath();
      ctx.moveTo(offset, -41);
      ctx.lineTo(offset * 0.85, -26);
      ctx.stroke();
    }
  }

  let lookX = 0;
  let lookY = 0;
  if (pointerNorm && rig.eyeOpen > 0.4) {
    lookX = Math.max(-3.5, Math.min(3.5, (pointerNorm.x - 0.5) * 9));
    lookY = Math.max(-2.5, Math.min(2.5, (pointerNorm.y - 0.45) * 7));
  }

  for (const side of [-1, 1]) {
    const ex = side * 19;
    const ey = -4;
    if (rig.happyEyes) {
      ctx.strokeStyle = pal.eye;
      ctx.lineWidth = 3.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ex, ey + 3, 8, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    } else if (rig.eyeOpen <= 0.12) {
      ctx.strokeStyle = pal.eye;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ex, ey - 1, 7.5, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    } else {
      const rx = rig.wideEyes ? 9.2 : 7.5;
      const ry = (rig.wideEyes ? 10 : 8.2) * rig.eyeOpen;
      ctx.fillStyle = pal.eye;
      ctx.beginPath();
      ctx.ellipse(ex + lookX, ey + lookY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex + lookX - 2.4, ey + lookY - 2.8 * rig.eyeOpen, rig.wideEyes ? 3.1 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + lookX + 2.2, ey + lookY + 2 * rig.eyeOpen, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (rig.blush > 0.05) {
    ctx.fillStyle = `rgba(251, 113, 133, ${rig.blush * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(-30, 8, 9, 5, 0, 0, Math.PI * 2);
    ctx.ellipse(30, 8, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!isKid) {
    ctx.fillStyle = pal.nose;
    ctx.beginPath();
    ctx.moveTo(-5, 6);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 11);
    ctx.closePath();
    ctx.fill();
  }

  if (rig.mouthOpen > 0.12) {
    ctx.fillStyle = "#9f1239";
    ctx.beginPath();
    ctx.ellipse(0, 16, 7 + rig.mouthOpen * 4, 4 + rig.mouthOpen * 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fda4af";
    ctx.beginPath();
    ctx.ellipse(0, 19 + rig.mouthOpen * 2, 4.5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (isKid) {
    ctx.strokeStyle = "#7c2d12";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 11, 7, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else {
    ctx.strokeStyle = "#44403c";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.quadraticCurveTo(-5, 18, -11, 15);
    ctx.moveTo(0, 11);
    ctx.quadraticCurveTo(5, 18, 11, 15);
    ctx.stroke();
  }

  if (!isKid) {
    ctx.strokeStyle = "rgba(68, 64, 60, 0.35)";
    ctx.lineWidth = 1.5;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 28, 7);
      ctx.lineTo(side * 49, 4);
      ctx.moveTo(side * 28, 12);
      ctx.lineTo(side * 48, 14);
      ctx.stroke();
    }
  }
  ctx.restore(); // end head

  if (clip === "typing") drawMiniKeyboard(ctx, 160, 252, timeSec);
  else if (clip === "gaming") drawMiniController(ctx, 160, 232, timeSec);
  else if (clip === "eat") drawSnackBowl(ctx, 160, 260, snapshot.progress);
  else if (clip === "fetch_ball") {
    ctx.fillStyle = "#bef264";
    ctx.beginPath();
    ctx.arc(rig.headX, rig.headY + 22, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (clip === "drink_milk") {
    ctx.fillStyle = "#fffbeb";
    ctx.beginPath();
    ctx.roundRect(148, 194, 24, 34, 6);
    ctx.fill();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(160, 194);
    ctx.lineTo(160, 174);
    ctx.stroke();
  } else if (clip === "cool_shades") {
    ctx.fillStyle = "#18181b";
    ctx.beginPath();
    ctx.roundRect(rig.headX - 34, rig.headY - 12, 28, 16, 4);
    ctx.roundRect(rig.headX + 6, rig.headY - 12, 28, 16, 4);
    ctx.fill();
    ctx.fillRect(rig.headX - 6, rig.headY - 6, 12, 3);
  }

  const drawPaw = (x: number, y: number, lifted = 0) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-lifted * 0.45);
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (lifted > 0.3) {
      ctx.fillStyle = pal.earInner;
      ctx.beginPath();
      ctx.arc(0, 1, 4.5, 0, Math.PI * 2);
      ctx.arc(-5, -4, 2.2, 0, Math.PI * 2);
      ctx.arc(0, -6, 2.2, 0, Math.PI * 2);
      ctx.arc(5, -4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  drawPaw(rig.leftPawX, rig.leftPawY, rig.leftPawLift);
  drawPaw(rig.rightPawX, rig.rightPawY, rig.rightPawLift);

  if (clip === "head_pat" || clip === "head_bump" || clip === "belly_up") {
    drawFloatingHearts(ctx, rig.headX, rig.headY - 46, timeSec);
  } else if (clip === "idle_sleep") {
    drawSleepZzz(ctx, rig.headX + 38, rig.headY - 26, timeSec);
  } else if (clip === "typing") {
    drawCodeSparks(ctx, 160, 212, timeSec);
  } else if (clip === "startle") {
    ctx.font = "bold 24px sans-serif";
    ctx.fillStyle = "#ef4444";
    ctx.fillText("!", rig.headX + 44, rig.headY - 38);
  } else if (clip === "head_tilt") {
    ctx.font = "bold 22px sans-serif";
    ctx.fillStyle = "#f97316";
    ctx.fillText("?", rig.headX + 42, rig.headY - 36);
  }

  ctx.restore(); // end whole-body transform
  ctx.restore(); // end scale
}

function drawMiniKeyboard(ctx: CanvasRenderingContext2D, cx: number, cy: number, timeSec: number) {
  ctx.save();
  ctx.fillStyle = "#292524";
  ctx.beginPath();
  ctx.roundRect(cx - 56, cy - 10, 112, 24, 6);
  ctx.fill();
  ctx.strokeStyle = "#57534e";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const activeKey = Math.floor(timeSec * 14) % 8;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i === activeKey ? "#fb923c" : "#e7e5e4";
    ctx.beginPath();
    ctx.roundRect(cx - 48 + i * 12.2, cy - 5, 9.5, 7, 2);
    ctx.fill();
  }
  ctx.fillStyle = "#d6d3d1";
  ctx.beginPath();
  ctx.roundRect(cx - 28, cy + 5, 56, 5, 2);
  ctx.fill();
  ctx.restore();
}

function drawMiniController(ctx: CanvasRenderingContext2D, cx: number, cy: number, timeSec: number) {
  ctx.save();
  const tilt = Math.sin(timeSec * 9) * 0.1;
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.roundRect(-34, -14, 68, 28, 12);
  ctx.fill();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(-24, -2, 12, 4);
  ctx.fillRect(-20, -6, 4, 12);
  ctx.fillStyle = Math.sin(timeSec * 16) > 0 ? "#f43f5e" : "#fb7185";
  ctx.beginPath();
  ctx.arc(16, 2, 3.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = Math.cos(timeSec * 16) > 0 ? "#22c55e" : "#4ade80";
  ctx.beginPath();
  ctx.arc(24, -4, 3.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSnackBowl(ctx: CanvasRenderingContext2D, cx: number, cy: number, progress: number) {
  ctx.save();
  ctx.fillStyle = "#fb923c";
  ctx.beginPath();
  ctx.roundRect(cx - 26, cy - 2, 52, 18, [4, 4, 12, 12]);
  ctx.fill();
  ctx.fillStyle = "#fed7aa";
  ctx.beginPath();
  ctx.ellipse(cx, cy - 2, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  const count = Math.max(1, Math.round((1 - progress) * 5));
  ctx.fillStyle = "#92400e";
  for (let i = 0; i < count; i++) {
    ctx.beginPath();
    ctx.arc(cx - 10 + i * 5, cy - 3 - (i % 2) * 2, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFloatingHearts(ctx: CanvasRenderingContext2D, x: number, y: number, timeSec: number) {
  ctx.save();
  ctx.font = "18px sans-serif";
  for (let i = 0; i < 3; i++) {
    const phase = (timeSec * 0.9 + i * 0.33) % 1;
    const hx = x - 22 + i * 22 + Math.sin(timeSec * 4 + i) * 6;
    const hy = y - phase * 38;
    ctx.globalAlpha = 1 - phase;
    ctx.fillStyle = "#f43f5e";
    ctx.fillText("♥", hx, hy);
  }
  ctx.restore();
}

function drawSleepZzz(ctx: CanvasRenderingContext2D, x: number, y: number, timeSec: number) {
  ctx.save();
  ctx.font = "bold 15px sans-serif";
  for (let i = 0; i < 3; i++) {
    const phase = (timeSec * 0.45 + i * 0.33) % 1;
    ctx.globalAlpha = Math.sin(phase * Math.PI);
    ctx.fillStyle = "#64748b";
    ctx.fillText("Z", x + phase * 18, y - phase * 34);
  }
  ctx.restore();
}

function drawCodeSparks(ctx: CanvasRenderingContext2D, x: number, y: number, timeSec: number) {
  const tokens = ["</>", "{ }", "=>", "fn()"];
  ctx.save();
  ctx.font = "bold 12px monospace";
  for (let i = 0; i < 2; i++) {
    const phase = (timeSec * 0.95 + i * 0.5) % 1;
    ctx.globalAlpha = 1 - phase;
    ctx.fillStyle = "#ea580c";
    ctx.fillText(tokens[(Math.floor(timeSec * 2) + i) % tokens.length], x - 55 + i * 90, y - phase * 32);
  }
  ctx.restore();
}

export function renderAnchorImagePet(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  snapshot: FSMStateSnapshot,
  timeSec: number
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);

  const scale = w / 320;
  ctx.save();
  ctx.scale(scale, scale);

  const clip = snapshot.activeStep.clipId;
  const breath = Math.sin(timeSec * 2.4) * 0.018;
  const env = Math.sin(snapshot.progress * Math.PI);

  let tx = 160;
  let ty = 281;
  let sx = 1 + breath;
  let sy = 1 - breath;
  let rot = 0;

  if (clip === "wave" || clip === "happy_wiggle") {
    rot = Math.sin(snapshot.progress * Math.PI * 5) * 0.14 * env;
    ty -= env * 10;
  } else if (clip === "head_pat" || clip === "head_bump" || clip === "ask_hug") {
    sx = 1 + 0.08 * env;
    sy = 1 - 0.08 * env;
    rot = Math.sin(snapshot.progress * Math.PI * 4) * 0.07 * env;
  } else if (clip === "head_tilt") {
    rot = 0.22 * env;
  } else if (clip === "lean_in") {
    sx = 1 + 0.2 * env;
    sy = 1 + 0.2 * env;
  } else if (clip === "shake_off") {
    tx += Math.sin(snapshot.progress * Math.PI * 16) * 10 * env;
  } else if (clip === "zoomies" || clip === "chase_tail" || clip === "happy_spin") {
    tx += Math.sin(snapshot.progress * Math.PI * 6) * 28 * env;
    ty -= Math.abs(Math.sin(snapshot.progress * Math.PI * 10)) * 18 * env;
    rot = Math.sin(snapshot.progress * Math.PI * 6) * 0.16 * env;
  } else if (clip === "startle" || clip === "pounce" || clip === "cheer_jump") {
    ty -= 42 * env;
  } else if (clip === "clap_hands" || clip === "finger_heart") {
    ty -= Math.abs(Math.sin(snapshot.progress * Math.PI * 6)) * 14;
  } else if (clip === "dangle") {
    rot = Math.sin(timeSec * 7) * 0.16;
    ty -= 18;
  } else if (clip === "drag_left" || clip === "drag_right") {
    const dir = clip === "drag_right" ? 1 : -1;
    const bounce = Math.abs(Math.sin(timeSec * 8.5)) * 9;
    rot = dir * 0.16 + Math.sin(timeSec * 8.5) * 0.04;
    tx += dir * 5;
    ty -= 10 + bounce;
    if (clip === "drag_left") {
      sx = -(1 + breath);
    }
  } else if (clip === "typing" || clip === "gaming" || clip === "drawing") {
    rot = Math.sin(timeSec * 12) * 0.05;
    ty += Math.sin(timeSec * 18) * 3;
  } else if (clip === "eat" || clip === "knead" || clip === "drink_milk") {
    ty += Math.abs(Math.sin(snapshot.progress * Math.PI * 8)) * 6;
  } else if (clip === "stretch") {
    sx = 1 + env * 0.16;
    sy = 1 - env * 0.06;
  } else if (clip === "idle_sleep" || clip === "lie_to_sleep") {
    // Cozy lying down & slow rhythmic sleep breathing
    sy = 0.88 + Math.sin(timeSec * 1.6) * 0.025;
    sx = 1.05 - Math.sin(timeSec * 1.6) * 0.015;
    ty = 284;
    rot = -0.06;
  } else if (clip === "idle_lie" || clip === "sit_to_lie") {
    sy = 0.92;
    sx = 1.04;
    ty = 282;
  }

  ctx.fillStyle = "rgba(28, 25, 23, 0.16)";
  ctx.beginPath();
  ctx.ellipse(tx, 275, 67, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(rot);
  ctx.scale(sx, sy);

  const maxDim = 250;
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const drawW = aspect >= 1 ? maxDim : maxDim * aspect;
  const drawH = aspect >= 1 ? maxDim / aspect : maxDim;
  ctx.drawImage(img, -drawW / 2, -drawH, drawW, drawH);
  ctx.restore();

  // Expressive props & overlays so every action visibly performs even before custom sprite/video is generated
  if (clip === "idle_sleep" || clip === "lie_to_sleep") {
    // Warm cozy blanket draped over lower half
    ctx.save();
    const bGrad = ctx.createLinearGradient(80, 185, 240, 272);
    bGrad.addColorStop(0, "#fed7aa");
    bGrad.addColorStop(1, "#fb923c");
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.roundRect(78, 188, 164, 84, [38, 38, 18, 18]);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(92, 198);
    ctx.quadraticCurveTo(160, 184, 228, 198);
    ctx.stroke();
    ctx.restore();
    drawSleepZzz(ctx, 212, 118, timeSec);
  }
  if (clip === "wave") {
    ctx.save();
    const waveAng = Math.sin(timeSec * 14) * 0.45;
    ctx.translate(232, 148);
    ctx.rotate(waveAng);
    ctx.font = "34px sans-serif";
    ctx.fillText("👋", -16, 12);
    ctx.restore();
  }
  if (clip === "finger_heart" || clip === "head_pat" || clip === "belly_up" || clip === "ask_hug") {
    drawFloatingHearts(ctx, 160, 84, timeSec);
  }
  if (clip === "clap_hands") {
    ctx.save();
    const bounce = Math.abs(Math.sin(timeSec * 12)) * 8;
    ctx.font = "30px sans-serif";
    ctx.fillText("👏", 216, 162 - bounce);
    ctx.restore();
  }
  if (clip === "cool_shades") {
    ctx.save();
    ctx.font = "30px sans-serif";
    ctx.fillText("🕶️", 214, 142);
    ctx.restore();
  }
  if (clip === "drink_milk") {
    ctx.save();
    ctx.font = "30px sans-serif";
    ctx.fillText("🧋", 214, 214);
    ctx.restore();
  }
  if (clip === "typing") {
    drawMiniKeyboard(ctx, 160, 260, timeSec);
    drawCodeSparks(ctx, 160, 180, timeSec);
  }
  if (clip === "gaming") drawMiniController(ctx, 160, 240, timeSec);
  if (clip === "eat") drawSnackBowl(ctx, 160, 264, snapshot.progress);

  ctx.restore();
}
