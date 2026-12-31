import {
  ActionCatalogItem,
  ClipId,
  FSMStateSnapshot,
  FSMStep,
  PetActionId,
  PetPosture,
  PetSpecies,
  RenderStyle,
  TransitionId,
} from "../types/pet";

const ALL_SPECIES: PetSpecies[] = ["cat", "dog", "kid", "other"];
const PET_ONLY: PetSpecies[] = ["cat", "dog", "other"];
const CAT_ONLY: PetSpecies[] = ["cat", "other"];
const DOG_ONLY: PetSpecies[] = ["dog", "other"];
const KID_ONLY: PetSpecies[] = ["kid"];

/**
 * Species-tailored action catalog:
 * - Cats get kneading, grooming, pouncing, slow blink, head bump, etc.
 * - Dogs get play bow, give paw, fetch ball, ear perk, shake off, etc.
 * - Kids get finger heart, clap hands, ask for hug, puff cheeks, happy spin,
 *   drawing, drink milk tea, cool shades, cheer jump — never tail chasing or kneading!
 */
export const ACTION_CATALOG: ActionCatalogItem[] = [
  // --- BASE POSTURES (3) ---
  {
    id: "idle_sit",
    name: "端坐发呆",
    kidName: "乖巧坐好",
    englishName: "Sitting Idle",
    description: "乖巧坐着轻轻呼吸、偶尔眨眼和晃尾巴的基础待机姿势。",
    kidDescription: "乖巧坐着微笑眨眼、自然呼吸的基础陪伴姿势。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 3600,
    isLoop: true,
    category: "base",
    species: ALL_SPECIES,
    imagePrompt: "sitting neatly upright facing forward with bright calm eyes, front paws together",
    videoPrompt: "The pet stays sitting calmly in place, gentle breathing, occasional blinking and subtle tail sway, #00FF00 green screen, locked camera, seamless loop.",
  },
  {
    id: "idle_lie",
    name: "慵懒趴着",
    kidName: "趴着翘脚丫",
    englishName: "Lying Down",
    description: "放松趴在桌面边缘，耳朵微动观察屏幕。",
    kidDescription: "放松地趴在桌面上托腮翘脚丫，好奇地看你工作。",
    requiredPosture: "lying",
    endPosture: "lying",
    durationMs: 4000,
    isLoop: true,
    category: "base",
    species: ALL_SPECIES,
    imagePrompt: "lying comfortably on belly with front paws stretched forward, relaxed curious gaze",
    videoPrompt: "The pet rests comfortably lying down, gentle breathing and slow blinking, subtle ear twitch, #00FF00 green screen, locked camera, seamless loop.",
  },
  {
    id: "idle_sleep",
    name: "蜷缩打盹",
    kidName: "盖被甜甜睡",
    englishName: "Curl Up",
    description: "缩成毛茸茸的一团安稳打瞌睡，伴随均匀呼吸。",
    kidDescription: "盖着小被子甜甜闭眼午睡，伴随均匀呼吸。",
    requiredPosture: "sleeping",
    endPosture: "sleeping",
    durationMs: 4600,
    isLoop: true,
    category: "base",
    species: ALL_SPECIES,
    imagePrompt: "curled up peacefully into a cozy ball sleeping with eyes closed and tail tucked around body",
    videoPrompt: "The pet sleeps peacefully curled into a ball, eyes closed, slow rhythmic breathing, #00FF00 green screen, locked camera, seamless loop.",
  },

  // --- SHARED INTERACTIONS ---
  {
    id: "wave",
    name: "挥爪打招呼",
    kidName: "挥手打招呼",
    englishName: "Wave Hello",
    description: "抬起前爪热情向你招手，如果正在趴着会先自然坐起来。",
    kidDescription: "抬起小手热情地向你挥手打招呼，笑得超甜。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "interact",
    species: ALL_SPECIES,
    imagePrompt: "sitting cheerfully raising its front right paw high waving hello, showing pink toe beans",
    videoPrompt: "From sitting pose, the pet cheerfully lifts its front right paw and waves hello twice, then lowers its paw back, #00FF00 green screen, locked camera.",
  },
  {
    id: "head_pat",
    name: "享受摸头",
    kidName: "开心摸头杀",
    englishName: "Head Pat",
    description: "被抚摸时眯起弯弯月牙眼、脸颊泛红并冒出爱心。",
    kidDescription: "被摸头时害羞眯起弯弯笑眼、脸颊红扑扑冒爱心。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "interact",
    species: ALL_SPECIES,
    imagePrompt: "sitting with eyes blissfully squinted shut, leaning head happily into a gentle pet",
    videoPrompt: "The sitting pet closes its eyes happily, tilts its head slightly into an invisible gentle pet, purring expression, #00FF00 green screen.",
  },
  {
    id: "head_tilt",
    name: "好奇歪头",
    englishName: "Head Tilt",
    description: "歪着小脑袋眨巴大眼睛，一脸好奇地盯着你在干嘛。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "interact",
    species: ALL_SPECIES,
    imagePrompt: "sitting with head tilted curiously at a cute 25-degree angle, wide sparkling eyes",
    videoPrompt: "The sitting pet tilts its head sideways curiously, holds the cute gaze, then straightens its head, #00FF00 green screen.",
  },
  {
    id: "lean_in",
    name: "凑近贴贴",
    englishName: "Lean In",
    description: "好奇地把小脸凑近屏幕前，几乎贴到玻璃上观察你。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "interact",
    species: ALL_SPECIES,
    imagePrompt: "leaning close toward the camera with wide bright curious eyes, adorable close-up posture",
    videoPrompt: "The sitting character leans forward close toward the viewer curiously, then sits back neatly, #00FF00 green screen.",
  },

  // --- CAT-EXCLUSIVE INTERACTIONS & COZY HABITS ---
  {
    id: "slow_blink",
    name: "信任慢眨眼",
    englishName: "Slow Blink",
    description: "猫咪专属：温柔地对你慢慢闭眼再睁开，表达满满信任。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "interact",
    species: CAT_ONLY,
    imagePrompt: "sitting serenely giving an affectionate slow blink with soft half-closed eyes",
    videoPrompt: "The sitting cat gazes warmly at the viewer and performs a slow affectionate blink, #00FF00 green screen.",
  },
  {
    id: "head_bump",
    name: "用头蹭蹭",
    englishName: "Head Bump",
    description: "亲昵地低下脑袋往前轻轻顶蹭，向你撒娇求关注。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "interact",
    species: CAT_ONLY,
    imagePrompt: "leaning forward affectionately lowering forehead for a cute playful head-bump nuzzle",
    videoPrompt: "The sitting cat leans forward and playfully bumps its forehead twice in an affectionate nuzzle, #00FF00 green screen.",
  },
  {
    id: "groom",
    name: "舔爪洗脸",
    englishName: "Groom / Wash Face",
    description: "猫咪专属：举起前爪认真舔毛擦脸，时刻保持精致干净。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2800,
    isLoop: false,
    category: "cozy",
    species: CAT_ONLY,
    imagePrompt: "sitting neatly raising one front paw to groom and wash its cheek and ear cleanly",
    videoPrompt: "The sitting cat licks its front paw and wipes it gently over its cheek and ear twice, #00FF00 green screen.",
  },
  {
    id: "knead",
    name: "咕噜踩奶",
    englishName: "Knead",
    description: "猫咪专属：两只前爪一左一右有节奏地交替踩踩，一脸陶醉。",
    requiredPosture: "lying",
    endPosture: "lying",
    durationMs: 3000,
    isLoop: true,
    category: "cozy",
    species: CAT_ONLY,
    imagePrompt: "kneading rhythmically with both front paws alternating softly with blissful half-closed eyes",
    videoPrompt: "The cat rhythmically kneads with alternating front paws in a cozy happy trance, #00FF00 green screen.",
  },
  {
    id: "pounce",
    name: "蓄力飞扑",
    englishName: "Pounce",
    description: "压低屁股摇一摇蓄力，随后向前帅气飞扑抓空气猎物！",
    requiredPosture: "lying",
    endPosture: "sitting",
    durationMs: 2500,
    isLoop: false,
    category: "play",
    species: CAT_ONLY,
    imagePrompt: "mid-air playful pounce leaping forward with outstretched front paws and focused hunter eyes",
    videoPrompt: "The lying cat wiggles its hindquarters in a hunter crouch, springs forward in a cute playful pounce, and lands sitting, #00FF00 green screen.",
  },

  // --- DOG-EXCLUSIVE TRICKS ---
  {
    id: "give_paw",
    name: "握手给爪",
    englishName: "Give Paw",
    description: "狗狗专属：乖巧伸出一只前爪递到你面前求握手奖励！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "interact",
    species: DOG_ONLY,
    imagePrompt: "sitting obediently extending one front paw forward toward the viewer for a polite handshake, happy tongue-out smile",
    videoPrompt: "The sitting dog eagerly lifts and extends its right front paw forward for a handshake with wagging tail, #00FF00 green screen.",
  },
  {
    id: "play_bow",
    name: "玩耍鞠躬",
    englishName: "Play Bow",
    description: "狗狗专属：前胸贴地、屁股高高翘起摇尾巴，邀请你一起玩！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2500,
    isLoop: false,
    category: "play",
    species: DOG_ONLY,
    imagePrompt: "doing an adorable energetic play bow with chest low to the ground, front paws forward and rear raised wagging tail",
    videoPrompt: "The dog drops into a playful bow with front elbows low and rear high wagging its tail enthusiastically, then pops back up, #00FF00 green screen.",
  },
  {
    id: "fetch_ball",
    name: "叼球求扔",
    englishName: "Fetch Ball",
    description: "狗狗专属：嘴里叼着小网球兴奋摇尾巴，眼神期待你丢出去！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2800,
    isLoop: false,
    category: "play",
    species: DOG_ONLY,
    imagePrompt: "sitting excitedly holding a bright yellow tennis ball in its mouth with sparkling eager eyes and wagging tail",
    videoPrompt: "The sitting dog holds a tennis ball in its mouth bouncing excitedly and wagging its tail inviting fetch, #00FF00 green screen.",
  },
  {
    id: "ear_perk",
    name: "竖耳倾听",
    englishName: "Ear Perk",
    description: "狗狗专属：听到零食袋声响瞬间竖起耳朵全神贯注倾听！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2200,
    isLoop: false,
    category: "interact",
    species: DOG_ONLY,
    imagePrompt: "sitting alert with ears perked straight up high and attentive curious expression listening intently",
    videoPrompt: "The sitting dog perks both ears upright attentively tilting slightly as if hearing a treat bag, #00FF00 green screen.",
  },
  {
    id: "shake_off",
    name: "甩甩毛发",
    englishName: "Shake It Off",
    description: "从头到尾巴快速抖动蓬松毛发，抖掉一整天的疲惫。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2200,
    isLoop: false,
    category: "cozy",
    species: PET_ONLY,
    imagePrompt: "shaking its head and fluffy body energetically with flapping ears",
    videoPrompt: "The pet briskly shakes its head and fluffy body from side to side to fluff its fur, then settles calmly, #00FF00 green screen.",
  },

  // --- PET-ONLY SHARED (CAT + DOG) ---
  {
    id: "belly_up",
    name: "翻肚皮撒娇",
    englishName: "Belly Up",
    description: "毫无防备地四脚朝天翻出软乎乎的肚皮求撸。",
    requiredPosture: "lying",
    endPosture: "lying",
    durationMs: 3000,
    isLoop: false,
    category: "interact",
    species: PET_ONLY,
    imagePrompt: "rolled playfully onto its back showing its soft fluffy belly with all four paws curled adorably in the air",
    videoPrompt: "From lying down, the pet rolls onto its back exposing its fluffy belly with curled paws wiggling playfully, #00FF00 green screen.",
  },
  {
    id: "chin_rest",
    name: "下巴贴桌",
    englishName: "Chin Rest",
    description: "把小下巴软软地垫在前爪和桌面上，静静陪你发呆。",
    requiredPosture: "lying",
    endPosture: "lying",
    durationMs: 3200,
    isLoop: true,
    category: "cozy",
    species: PET_ONLY,
    imagePrompt: "resting its chin flat and cozy between its front paws on the ground looking calmly forward",
    videoPrompt: "The lying pet lowers its head gently to rest its chin flat on its front paws and sighs comfortably, #00FF00 green screen.",
  },
  {
    id: "chase_tail",
    name: "追自己尾巴",
    englishName: "Chase Tail",
    description: "突然发现自己的尾巴在动，原地转圈圈抓尾巴！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2800,
    isLoop: false,
    category: "play",
    species: PET_ONLY,
    imagePrompt: "spinning playfully in a circle trying to catch its own fluffy tail with excited bright eyes",
    videoPrompt: "The pet spins energetically in a playful circle chasing its own tail twice, then stops sitting dizzy, #00FF00 green screen.",
  },
  {
    id: "zoomies",
    name: "突然跑酷撒欢",
    englishName: "Zoomies",
    description: "莫名其妙进入电量爆棚模式，左右来回疾跑撒欢！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2800,
    isLoop: false,
    category: "play",
    species: PET_ONLY,
    imagePrompt: "dashing playfully at full speed with wide excited eyes, windswept ears and dynamic bouncing stride",
    videoPrompt: "The pet bursts into silly energetic zoomies bouncing left and right excitedly before skidding back to a neat sit, #00FF00 green screen.",
  },

  // --- KID-EXCLUSIVE ADORABLE ACTIONS (9) ---
  {
    id: "finger_heart",
    name: "比心发射",
    englishName: "Finger Heart",
    description: "萌娃专属：双手举过头顶比个大爱心，向你发射满满爱意！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "interact",
    species: KID_ONLY,
    imagePrompt: "making a big adorable heart shape with both arms raised above head with a beaming sweet smile",
    videoPrompt: "The child raises both little hands to form an adorable heart shape with a bright happy smile, #00FF00 green screen.",
  },
  {
    id: "clap_hands",
    name: "拍手鼓掌",
    englishName: "Clap Hands",
    description: "萌娃专属：开心地拍拍小手为你加油鼓掌，“你真棒”！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "interact",
    species: KID_ONLY,
    imagePrompt: "clapping both little hands together joyfully with laughing eyes cheering enthusiastically",
    videoPrompt: "The child claps both little hands rhythmically with joyful giggling smile cheering you on, #00FF00 green screen.",
  },
  {
    id: "ask_hug",
    name: "张手要抱抱",
    englishName: "Ask for Hug",
    description: "萌娃专属：张开两条小胳膊仰起小脸求抱抱，心都融化了！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "interact",
    species: KID_ONLY,
    imagePrompt: "stretching both little arms wide open toward the viewer asking for a warm hug with big sparkling puppy-dog eyes",
    videoPrompt: "The child opens both arms wide reaching forward sweetly asking for a hug with a warm smile, #00FF00 green screen.",
  },
  {
    id: "puff_cheeks",
    name: "鼓腮帮子卖萌",
    englishName: "Puff Cheeks",
    description: "萌娃专属：气鼓鼓地鼓起圆圆小脸蛋，假装生气其实超可爱！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2500,
    isLoop: false,
    category: "interact",
    species: KID_ONLY,
    imagePrompt: "adorably puffing out both chubby cheeks in a cute playful pout with hands on hips",
    videoPrompt: "The child puffs out both cheeks in an adorable playful pout, then bursts into a giggle, #00FF00 green screen.",
  },
  {
    id: "drawing",
    name: "认真涂鸦画画",
    englishName: "Drawing",
    description: "萌娃专属：趴在桌上握着彩色蜡笔认真画画，安静陪你办公。",
    requiredPosture: "lying",
    endPosture: "lying",
    durationMs: 3400,
    isLoop: true,
    category: "cozy",
    species: KID_ONLY,
    imagePrompt: "lying comfortably on belly holding a colorful crayon drawing happily on a tiny sketchpad with focused cute expression",
    videoPrompt: "The child lies comfortably drawing enthusiastically on a little sketchbook with a crayon, #00FF00 green screen.",
  },
  {
    id: "drink_milk",
    name: "咕嘟喝牛奶",
    englishName: "Drink Milk",
    description: "萌娃专属：双手捧着小吸管杯咕嘟咕嘟喝牛奶，补充能量！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 3000,
    isLoop: false,
    category: "cozy",
    species: KID_ONLY,
    imagePrompt: "sitting happily holding a cute little milk cup with a straw with both hands sipping happily",
    videoPrompt: "The child holds a cute straw cup with both hands sipping milk happily and smiling with satisfaction, #00FF00 green screen.",
  },
  {
    id: "happy_spin",
    name: "开心转圈圈",
    englishName: "Happy Spin",
    description: "萌娃专属：张开双臂原地开心转圈圈，像一架快乐小飞机！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "play",
    species: KID_ONLY,
    imagePrompt: "twirling joyfully in a playful spin with arms outstretched wide like an airplane and big joyful laugh",
    videoPrompt: "The child stands and twirls joyfully with arms stretched wide like an airplane laughing happily, #00FF00 green screen.",
  },
  {
    id: "cool_shades",
    name: "戴墨镜耍酷",
    englishName: "Cool Shades",
    description: "萌娃专属：酷酷地架起迷你小墨镜比个耶，气场两米八！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2800,
    isLoop: true,
    category: "play",
    species: KID_ONLY,
    imagePrompt: "wearing tiny stylish cool sunglasses giving a confident peace sign V-gesture with a cheeky grin",
    videoPrompt: "The child puts on tiny cool sunglasses and flashes a playful peace sign with a cheeky smile, #00FF00 green screen.",
  },
  {
    id: "cheer_jump",
    name: "欢呼跳起来",
    englishName: "Cheer Jump",
    description: "萌娃专属：高举双臂欢呼原地起跳，“太棒啦”！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "play",
    species: KID_ONLY,
    imagePrompt: "jumping cheerfully in mid-air with both arms raised high in victory and a huge radiant smile",
    videoPrompt: "The child hops up cheerfully raising both arms high in celebration with a big bright smile, #00FF00 green screen.",
  },

  // --- SHARED COZY & OFFICE/PLAYFUL ---
  {
    id: "stretch",
    name: "大伸懒腰",
    englishName: "Stretch",
    description: "前爪向前伸展弓背打个大大的懒腰，办公久坐提醒神器。",
    kidDescription: "高举双臂打个大大的懒腰，提醒你也起来活动活动！",
    requiredPosture: "lying",
    endPosture: "sitting",
    durationMs: 2800,
    isLoop: false,
    category: "cozy",
    species: ALL_SPECIES,
    imagePrompt: "extending front paws far forward in a big satisfying downward stretch with arched back",
    videoPrompt: "From lying down, the pet extends its front paws forward into a big satisfying stretch, then settles into sitting, #00FF00 green screen.",
  },
  {
    id: "yawn",
    name: "打大哈欠",
    englishName: "Yawn",
    description: "张大嘴巴打一个困倦的哈欠，顺势进入午睡模式。",
    kidDescription: "揉揉小眼睛张嘴打个大哈欠，困得快要眯眼睛啦。",
    requiredPosture: "lying",
    endPosture: "sleeping",
    durationMs: 2600,
    isLoop: false,
    category: "cozy",
    species: ALL_SPECIES,
    imagePrompt: "lying down opening mouth wide in an adorable big sleepy yawn with eyes squeezed shut",
    videoPrompt: "The lying character opens mouth wide in a cute sleepy yawn and settles into sleeping, #00FF00 green screen.",
  },
  {
    id: "eat",
    name: "炫小零食",
    kidName: "吃小零食",
    englishName: "Snack Time",
    description: "低头开心啃小鱼干/冻干，吃饱后心满意足舔舔嘴唇。",
    kidDescription: "捧着美味小曲奇和小零食咔哧咔哧吃得超香！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 3000,
    isLoop: false,
    category: "cozy",
    species: ALL_SPECIES,
    imagePrompt: "sitting happily nibbling delicious pet treats from a tiny cute bowl in front of it",
    videoPrompt: "The sitting character eagerly nibbles on a tiny treat happily, #00FF00 green screen.",
  },
  {
    id: "typing",
    name: "陪你敲键盘",
    englishName: "Type Along",
    description: "搬出迷你机械键盘认真陪你写代码、写文档，职场最佳搭子。",
    kidDescription: "搬出迷你小键盘有模有样地陪爸爸妈妈一起“上班”！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 3400,
    isLoop: true,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "sitting focused tapping both front paws eagerly on a cute miniature mechanical keyboard in front of it",
    videoPrompt: "The sitting character rapidly taps eagerly on a cute miniature mechanical keyboard with a focused expression, #00FF00 green screen.",
  },
  {
    id: "gaming",
    name: "掏手柄打游戏",
    englishName: "Play Video Games",
    description: "摸鱼时间到！掏出迷你游戏手柄全神贯注搓大招。",
    kidDescription: "双手捧着迷你复古小手柄全神贯注打游戏！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 3400,
    isLoop: true,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "sitting excitedly holding a miniature retro game controller with both front paws pressing buttons",
    videoPrompt: "The sitting character holds a tiny retro game controller leaning side to side excitedly, #00FF00 green screen.",
  },
  {
    id: "peek_screen",
    name: "偷看屏幕",
    englishName: "Peek at Screen",
    description: "悄悄探出半个小脑袋偷瞄你正在做什么，眼神充满八卦。",
    requiredPosture: "lying",
    endPosture: "sitting",
    durationMs: 2600,
    isLoop: false,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "peeking up slyly with big mischievous eyes peering over an invisible desk edge",
    videoPrompt: "The character slowly peeks upward with wide mischievous eyes scanning left and right, #00FF00 green screen.",
  },
  {
    id: "happy_wiggle",
    name: "开心摇摆",
    englishName: "Happy Wiggle",
    description: "开心地左右扭动小身体和尾巴，隔着屏幕传递好心情。",
    kidDescription: "开心地跟着节奏左右摇摆扭扭舞，隔着屏幕传递好心情！",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2400,
    isLoop: false,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "wiggling its body happily from side to side with joyful smiling eyes",
    videoPrompt: "The sitting character wiggles happily side to side with bright smile, #00FF00 green screen.",
  },
  {
    id: "startle",
    name: "吓了一跳",
    englishName: "Startle",
    description: "突然被什么声响吓到原地弹起，然后淡定假装无事发生。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2200,
    isLoop: false,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "startled jumping slightly off the ground with wide surprised eyes",
    videoPrompt: "The sitting character gets comically startled, hops upward with wide surprised eyes, lands and calms down, #00FF00 green screen.",
  },
  {
    id: "dangle",
    name: "悬空晃爪",
    kidName: "被拎起晃脚丫",
    englishName: "Dangle",
    description: "被你用鼠标一把拎起来时，四只小爪子无辜地悬空晃荡。",
    kidDescription: "被你用鼠标拎起挪位置时，两条小腿无辜地悬空晃荡。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 2200,
    isLoop: false,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "being gently lifted in mid-air with paws dangling adorably helpless",
    videoPrompt: "The character hangs gently in mid-air swaying slightly with innocent blinking eyes, #00FF00 green screen.",
  },
  {
    id: "drag_right",
    name: "向右拖拽奔跑",
    kidName: "向右拖拽小跑",
    englishName: "Drag Right",
    description: "向右拖动桌宠时的专属动作（参考 Codex hatch-pet，生成此项即可自动镜像兼容向左拖拽）。",
    kidDescription: "向右拖动萌娃时的专属动作（生成此项即可自动镜像兼容向左拖拽）。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 1100,
    isLoop: true,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "facing right and moving briskly to the right with lively alternating running paws and slight forward lean, NO speed lines, NO dust clouds, NO floor shadow",
    videoPrompt: "The character faces right and runs briskly to the right with lively alternating stride cadence, NO speed lines, NO dust, NO floor shadow, #00FF00 green screen, locked camera, seamless loop.",
  },
  {
    id: "drag_left",
    name: "向左拖拽奔跑",
    kidName: "向左拖拽小跑",
    englishName: "Drag Left",
    description: "向左拖动桌宠时的专属动作（若未单独生成，会自动水平镜像「向右拖拽」的每帧动画）。",
    kidDescription: "向左拖动萌娃时的专属动作（若未单独生成，会自动水平镜像「向右拖拽」的每帧动画）。",
    requiredPosture: "sitting",
    endPosture: "sitting",
    durationMs: 1100,
    isLoop: true,
    category: "play",
    species: ALL_SPECIES,
    imagePrompt: "facing left and moving briskly to the left with lively alternating running paws and slight forward lean, NO speed lines, NO dust clouds, NO floor shadow",
    videoPrompt: "The character faces left and runs briskly to the left with lively alternating stride cadence, NO speed lines, NO dust, NO floor shadow, #00FF00 green screen, locked camera, seamless loop.",
  },
];

export const ALL_ACTION_IDS: PetActionId[] = ACTION_CATALOG.map((a) => a.id);

export const ACTION_MAP: Record<PetActionId, ActionCatalogItem> = ACTION_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<PetActionId, ActionCatalogItem>
);

export function getActionsForSpecies(species: PetSpecies): ActionCatalogItem[] {
  return ACTION_CATALOG.filter((a) => a.species.includes(species));
}

export function getActionDisplayName(action: ActionCatalogItem, species: PetSpecies): string {
  return species === "kid" && action.kidName ? action.kidName : action.name;
}

export function getActionDescription(action: ActionCatalogItem, species: PetSpecies): string {
  return species === "kid" && action.kidDescription ? action.kidDescription : action.description;
}

export function getFeaturedActionsForSpecies(species: PetSpecies): PetActionId[] {
  if (species === "kid") {
    return ["wave", "finger_heart", "clap_hands", "ask_hug", "drag_right", "drink_milk"];
  }
  if (species === "dog") {
    return ["wave", "give_paw", "play_bow", "fetch_ball", "drag_right", "eat"];
  }
  return ["wave", "head_pat", "knead", "typing", "drag_right", "stretch"];
}

interface TransitionEdge {
  id: TransitionId;
  from: PetPosture;
  to: PetPosture;
  label: string;
  durationMs: number;
}

export const POSTURE_TRANSITIONS: TransitionEdge[] = [
  { id: "sit_to_lie", from: "sitting", to: "lying", label: "缓缓趴下", durationMs: 900 },
  { id: "lie_to_sit", from: "lying", to: "sitting", label: "起身坐好", durationMs: 900 },
  { id: "lie_to_sleep", from: "lying", to: "sleeping", label: "蜷缩入睡", durationMs: 1050 },
  { id: "sleep_to_lie", from: "sleeping", to: "lying", label: "迷糊醒来", durationMs: 1000 },
];

export function getIdleActionForPosture(posture: PetPosture): PetActionId {
  if (posture === "lying") return "idle_lie";
  if (posture === "sleeping") return "idle_sleep";
  return "idle_sit";
}

export function planPosturePath(from: PetPosture, to: PetPosture): TransitionEdge[] {
  if (from === to) return [];
  const queue: { posture: PetPosture; path: TransitionEdge[] }[] = [
    { posture: from, path: [] },
  ];
  const visited = new Set<PetPosture>([from]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of POSTURE_TRANSITIONS) {
      if (edge.from !== current.posture || visited.has(edge.to)) continue;
      const nextPath = [...current.path, edge];
      if (edge.to === to) return nextPath;
      visited.add(edge.to);
      queue.push({ posture: edge.to, path: nextPath });
    }
  }
  return [];
}

export class PetStateMachine {
  private currentPosture: PetPosture = "sitting";
  private lastLongActionId: PetActionId = "idle_sit";
  private activeStep: FSMStep;
  private queue: FSMStep[] = [];
  private stepElapsedMs = 0;
  private idleSinceMs = 0;
  private shortStreak = 0;
  private mood = 88;
  private energy = 90;
  private lastBubble: string | undefined;
  private bubbleExpiresAt = 0;

  constructor(initialPosture: PetPosture = "sitting") {
    this.currentPosture = initialPosture;
    this.lastLongActionId = getIdleActionForPosture(initialPosture);
    this.activeStep = this.makeLongStep(this.lastLongActionId);
  }

  private makeLongStep(actionId: PetActionId): FSMStep {
    const action = ACTION_MAP[actionId] ?? ACTION_MAP.idle_sit;
    return {
      clipId: action.id,
      label: action.name,
      fromPosture: action.requiredPosture,
      toPosture: action.endPosture,
      durationMs: action.durationMs,
      isLoop: true,
      isTransition: false,
    };
  }

  public resumeLongAction() {
    const step = this.makeLongStep(this.lastLongActionId);
    this.currentPosture = step.toPosture;
    this.activeStep = step;
    this.queue = [];
    this.stepElapsedMs = 0;
    this.idleSinceMs = 0;
  }

  private makeTransitionStep(edge: TransitionEdge): FSMStep {
    return {
      clipId: edge.id,
      label: edge.label,
      fromPosture: edge.from,
      toPosture: edge.to,
      durationMs: edge.durationMs,
      isLoop: false,
      isTransition: true,
    };
  }

  public say(text: string, durationMs = 2600) {
    this.lastBubble = text;
    this.bubbleExpiresAt = performance.now() + durationMs;
  }

  public triggerAction(
    actionId: PetActionId,
    customBubble?: string,
    immediate = false,
    loopOverride?: boolean
  ): FSMStep[] {
    const action = ACTION_MAP[actionId];
    if (!action) return [];

    const effectiveLoop = loopOverride ?? action.isLoop;
    const isDragAction =
      actionId === "dangle" || actionId === "drag_left" || actionId === "drag_right";
    if (isDragAction && this.activeStep.clipId === actionId) {
      if (effectiveLoop) this.activeStep.isLoop = true;
      if (customBubble) this.say(customBubble, 1800);
      return [this.activeStep];
    }

    // Remember the latest long-running companion action (excluding drag loops)
    if (effectiveLoop && !isDragAction) {
      this.lastLongActionId = action.id;
      this.shortStreak = 0;
    }

    if (isDragAction || immediate) {
      this.currentPosture = action.requiredPosture;
      this.activeStep = {
        clipId: action.id,
        label: action.name,
        fromPosture: action.requiredPosture,
        toPosture: action.endPosture,
        durationMs: action.durationMs,
        isLoop: effectiveLoop,
        isTransition: false,
      };
      this.queue = effectiveLoop ? [] : [this.makeLongStep(this.lastLongActionId)];
      this.stepElapsedMs = 0;
      this.idleSinceMs = 0;
      if (customBubble) this.say(customBubble, 2600);
      return [this.activeStep];
    }

    const startPosture = this.activeStep.isTransition
      ? this.activeStep.toPosture
      : this.currentPosture;

    const transitionEdges = planPosturePath(startPosture, action.requiredPosture);
    const plannedSteps: FSMStep[] = transitionEdges.map((e) => this.makeTransitionStep(e));

    const mainStep: FSMStep = {
      clipId: action.id,
      label: action.name,
      fromPosture: action.requiredPosture,
      toPosture: action.endPosture,
      durationMs: action.durationMs,
      isLoop: action.isLoop,
      isTransition: false,
    };
    plannedSteps.push(mainStep);

    if (!action.isLoop) {
      plannedSteps.push(this.makeLongStep(this.lastLongActionId));
    }

    if (action.category === "interact" || actionId === "eat" || actionId === "drink_milk") {
      this.mood = Math.min(100, this.mood + 5);
    }

    if (customBubble) {
      this.say(customBubble);
    }

    this.idleSinceMs = 0;

    if (this.activeStep.isTransition) {
      this.queue = plannedSteps;
    } else {
      const [first, ...rest] = plannedSteps;
      this.activeStep = first;
      this.queue = rest;
      this.stepElapsedMs = 0;
    }

    return plannedSteps;
  }

  public tick(
    deltaMs: number,
    autoIdleBehavior: boolean,
    allowedActions: PetActionId[],
    species: PetSpecies = "cat"
  ) {
    const now = performance.now();
    if (this.lastBubble && now > this.bubbleExpiresAt) {
      this.lastBubble = undefined;
    }

    this.stepElapsedMs += deltaMs;

    if (this.activeStep.isLoop) {
      this.idleSinceMs += deltaMs;
      if (this.stepElapsedMs >= this.activeStep.durationMs) {
        this.stepElapsedMs = this.stepElapsedMs % this.activeStep.durationMs;
      }

      const clip = this.activeStep.clipId;
      if (clip === "drag_left" || clip === "drag_right" || clip === "dangle") {
        return;
      }

      // Natural, lively autonomous rhythm:
      // - idle_sit: ~12s
      // - other long companion states (lying, drawing, typing, gaming, etc.): ~22s
      // - idle_sleep: ~32s
      const autoIdleIntervalMs =
        clip === "idle_sleep" ? 32000 : clip === "idle_sit" ? 12000 : 22000;

      if (autoIdleBehavior && this.queue.length === 0 && this.idleSinceMs > autoIdleIntervalMs) {
        this.idleSinceMs = 0;
        const speciesActions = getActionsForSpecies(species).filter((a) =>
          allowedActions.includes(a.id)
        );
        const eligible = speciesActions.filter(
          (a) =>
            a.id !== this.activeStep.clipId &&
            a.id !== "dangle" &&
            a.id !== "drag_left" &&
            a.id !== "drag_right"
        );
        const shortCandidates = eligible.filter((a) => !a.isLoop);
        const longCandidates = eligible.filter((a) => a.isLoop);

        // 50% chance to switch long state immediately, and guaranteed after 2 short gestures in a row
        // so the pet visibly cycles across sitting / lying / drawing / sleeping / typing!
        const preferLong =
          longCandidates.length > 0 &&
          (shortCandidates.length === 0 || this.shortStreak >= 2 || Math.random() < 0.5);
        const pool = preferLong ? longCandidates : shortCandidates;
        if (pool.length > 0) {
          const pick = pool[Math.floor(Math.random() * pool.length)];
          if (pick.isLoop) {
            this.shortStreak = 0;
          } else {
            this.shortStreak += 1;
          }
          this.triggerAction(pick.id, undefined, true);
        }
      }
      return;
    }

    if (this.stepElapsedMs >= this.activeStep.durationMs) {
      this.currentPosture = this.activeStep.toPosture;
      const next = this.queue.shift();
      if (next) {
        this.activeStep = next;
        this.stepElapsedMs = 0;
      } else {
        this.activeStep = this.makeLongStep(this.lastLongActionId);
        this.stepElapsedMs = 0;
      }
    }
  }

  public getSnapshot(): FSMStateSnapshot {
    const progress = Math.min(
      1,
      Math.max(0, this.stepElapsedMs / Math.max(1, this.activeStep.durationMs))
    );
    return {
      currentPosture: this.currentPosture,
      activeStep: this.activeStep,
      queue: [...this.queue],
      progress,
      mood: this.mood,
      energy: this.energy,
      lastBubble: this.lastBubble,
    };
  }
}

export function getClipLabel(clipId: ClipId): string {
  const edge = POSTURE_TRANSITIONS.find((e) => e.id === clipId);
  if (edge) return edge.label;
  return ACTION_MAP[clipId as PetActionId]?.name ?? clipId;
}

const KID_ACTION_PROMPTS: Partial<Record<PetActionId, string>> = {
  idle_sit:
    "sitting neatly upright facing forward with a calm, natural gentle expression closely matching the reference photo's real eyes and mouth (subtle breathing, one gentle blink, tiny natural head sway — do NOT exaggerate into a wide open-mouth grin)",
  idle_lie:
    "lying comfortably on belly in a slightly pulled-back three-quarter view with natural realistic toddler head-to-body proportion (NOT an oversized big head or close-up bobblehead), both hands folded neatly under chin looking softly forward-left with calm natural expression. BOTH thighs stay flat and horizontal along the ground in every frame (NEVER fold the near leg forward over the hip or twist the hip sideways). ONLY bend at the knees at the rear end so the calves and bare baby feet lift smoothly up and down behind the knees in a symmetric 8-frame seesaw cycle: Row 1 (Frames 1-4) = far knee bends lifting the far bare foot gently up -> peak -> down while near leg rests flat; Row 2 (Frames 5-8) = near knee bends at the rear lifting the near bare foot gently up -> peak -> down (same natural rear-knee angle as Row 1, keeping the hip/overalls flat and unchanged) while far leg rests flat",
  idle_sleep:
    "curled up peacefully napping under a soft tiny blanket with eyes gently closed and sweet sleeping expression; if any reference photo shows the child sleeping or with eyes closed, closely match their real closed-eye eyelashes, round chubby cheek contour, nose, and lips from that sleeping photo while keeping the consistent outfit",
  wave: "happily raising one hand waving hello toward the camera with a bright cheerful smile",
  head_pat: "closing eyes happily with rosy cheeks enjoying a gentle head pat",
  head_tilt: "tilting head curiously to one side with wide bright eyes and cute questioning expression",
  lean_in: "leaning close toward the camera with wide curious eyes and adorable expression",
  stretch: "stretching both arms high up into a refreshing big stretch with happy squinted eyes",
  yawn: "opening mouth in a cute sleepy yawn while rubbing one eye gently",
  eat: "happily nibbling on a yummy cookie snack with puffed happy cheeks",
  typing: "sitting focused tapping both hands eagerly on a miniature mechanical keyboard",
  gaming: "sitting excitedly holding a miniature retro game controller with both hands playing intently",
  peek_screen: "peeking slyly upward with big curious eyes peering over a desk edge",
  happy_wiggle: "wiggling and swaying happily side to side with joyful laughing expression",
  startle: "jumping slightly in comical surprise with wide round eyes and tiny raised hands",
  dangle: "gently lifted in mid-air with dangling legs and innocent blinking expression",
  drag_right:
    "facing right in natural side-profile doing a lively, bouncy chubby toddler little run to the right: torso leaning slightly forward (~12 degrees) into the run, bent elbows actively swinging back-and-forth opposite to the legs (one hand pumping forward, the opposite arm swinging back behind the body — NEVER frozen arms!), compact baby-proportioned running steps with rear heel kicking up playfully behind and gentle up-down running bounce, looking happily ahead to the right with a bright natural smile, NO speed lines, NO dust clouds, NO floor shadow",
  drag_left:
    "facing left in natural side-profile doing a lively, bouncy chubby toddler little run to the left: torso leaning slightly forward (~12 degrees) into the run, bent elbows actively swinging back-and-forth opposite to the legs (one hand pumping forward, the opposite arm swinging back behind the body — NEVER frozen arms!), compact baby-proportioned running steps with rear heel kicking up playfully behind and gentle up-down running bounce, looking happily ahead to the left with a bright natural smile, NO speed lines, NO dust clouds, NO floor shadow",
  finger_heart: "forming a big heart shape with both arms raised above head and a beaming sweet smile",
  clap_hands: "clapping both hands together joyfully with laughing eyes cheering enthusiastically",
  ask_hug: "stretching both arms wide open toward the camera asking for a warm hug with bright eyes",
  puff_cheeks: "puffing out both chubby cheeks in an adorable playful pout with hands on hips",
  drawing: "lying comfortably on belly holding a colorful crayon drawing happily on a tiny sketchbook",
  drink_milk: "sitting happily holding a cute milk cup with a straw using both hands sipping happily",
  happy_spin: "twirling joyfully in a playful spin with arms outstretched wide like an airplane",
  cool_shades: "wearing tiny cool black sunglasses flashing a playful peace sign V-gesture with a cheeky grin",
  cheer_jump: "jumping cheerfully in mid-air with both arms raised high in victory and a huge radiant smile",
};

/**
 * Builds high-fidelity identity-locked action prompts (MiniJo realistic photography fidelity by default,
 * or faithful soft chibi style if chosen).
 */
export function getActionPromptForSpecies(
  actionId: PetActionId,
  species: PetSpecies,
  kind: "image" | "video" = "image",
  style: RenderStyle = "realistic"
): string {
  const action = ACTION_MAP[actionId];
  const baseMotion =
    species === "kid"
      ? KID_ACTION_PROMPTS[actionId] ?? action.imagePrompt
      : kind === "video"
      ? action.videoPrompt
      : action.imagePrompt;

  const styleDirective =
    style === "realistic"
      ? species === "kid"
        ? "STRICT FACIAL IDENTITY LOCK: Photorealistic high-resolution studio portrait of the EXACT same real child from the reference photo(s). Preserve exact face, eyes, eyebrows, nose, mouth, hairstyle, skin tone, and exact clothing details pixel-faithfully. NOT cartoon, NOT generic 3D doll."
        : "STRICT IDENTITY LOCK: Photorealistic studio photograph of the EXACT same real individual pet from the reference photo(s). Preserve exact asymmetric fur patches, markings, eye color & shape, nose color, ear shape, whisker pattern, and natural fur texture. NOT cartoon, NOT 3D toy, NOT illustration."
      : species === "kid"
      ? "FAITHFUL IDENTITY LOCK: Soft cute stylized 2.5D portrait that still clearly looks like the EXACT child from the reference photo(s), preserving exact hairstyle, recognizable facial likeness, smile, and exact outfit."
      : "FAITHFUL IDENTITY LOCK: Cute soft stylized portrait that still preserves the exact fur markings, face patches, ear shape, eye color, and collar of the pet in the reference photo(s).";

  if (kind === "video") {
    return `${styleDirective} Action: ${baseMotion} Clean #00FF00 chroma green studio background, locked static camera.`;
  }
  return `${styleDirective} Pose/Action: ${baseMotion}. Full body centered with generous margin, clean soft studio lighting, no drop shadow.`;
}

export interface SpriteLayoutSpec {
  cols: number;
  rows: number;
  frames: number;
  aspectLabel: string;
}

const EIGHT_FRAME_ACTIONS = new Set<PetActionId>([
  "idle_lie",
  "drag_right",
  "drag_left",
  "zoomies",
  "chase_tail",
  "happy_spin",
  "happy_wiggle",
  "shake_off",
  "fetch_ball",
]);

const FOUR_FRAME_ACTIONS = new Set<PetActionId>([
  "wave",
  "head_tilt",
  "slow_blink",
  "head_pat",
  "head_bump",
  "lean_in",
  "ear_perk",
  "give_paw",
  "finger_heart",
  "ask_hug",
  "puff_cheeks",
  "cool_shades",
]);

/**
 * Action-adaptive sprite sheet layout inspired by Codex hatch-pet:
 * - 4 frames (2x2, 1:1): crisp short gestures & expressions (waving, head tilt, heart, etc.)
 * - 6 frames (3x2, 3:2): calm idle loops & daily actions (idle, typing, stretch, eating, etc.)
 * - 8 frames (4x2, 2:1): high-motion directional/running/spinning loops (drag_right/left, zoomies, etc.)
 */
export function getActionSpriteLayout(actionId: PetActionId): SpriteLayoutSpec {
  if (EIGHT_FRAME_ACTIONS.has(actionId)) {
    return { cols: 4, rows: 2, frames: 8, aspectLabel: "2:1 landscape" };
  }
  if (FOUR_FRAME_ACTIONS.has(actionId)) {
    return { cols: 2, rows: 2, frames: 4, aspectLabel: "1:1 square" };
  }
  return { cols: 3, rows: 2, frames: 6, aspectLabel: "3:2 landscape" };
}

/**
 * SpriteSheet + Codex hatch-pet adaptive-frame transparent animation sprite sheet prompt.
 * Automatically picks 4 frames (2x2), 6 frames (3x2), or 8 frames (4x2) based on action complexity.
 */
export function buildSpriteSheetPrompt(params: {
  actionId: PetActionId;
  species: PetSpecies;
  style?: RenderStyle;
  petName: string;
  breed: string;
}): string {
  const { actionId, species, style = "realistic", breed } = params;
  const action = ACTION_MAP[actionId];
  const layout = getActionSpriteLayout(actionId);
  const displayName = getActionDisplayName(action, species);
  const motionDesc =
    species === "kid"
      ? KID_ACTION_PROMPTS[actionId] ?? action.imagePrompt
      : action.imagePrompt;

  const isDirectionalRun = actionId === "drag_right" || actionId === "drag_left";
  const dirWord = actionId === "drag_left" ? "left" : "right";

  const cycleRule = isDirectionalRun
    ? species === "kid"
      ? `STRICT SEAMLESS 8-FRAME BOUNCY TODDLER RUN CYCLE (moving ${dirWord}, ~12-degree forward running lean, ACTIVE alternating bent-elbow arm swing opposite to legs — arms MUST swing front-and-back, NOT frozen in front; compact cute baby-proportioned running steps with rear heel kicking up playfully; Row 2 MUST be the opposite leg/arm phase of Row 1, NO duplicate frames, Frame 8 flows directly into Frame 1): ` +
        "Row 1 (NEAR leg & FAR arm forward): " +
        "Frame 1 = NEAR foot landing slightly ahead, FAR arm pumping forward, NEAR arm swung back; " +
        "Frame 2 = cushioned down-pose on NEAR leg, FAR heel kicking up behind, arms passing torso; " +
        "Frame 3 = energetic push-off from NEAR leg, FAR knee driving forward, NEAR arm swinging forward; " +
        "Frame 4 = light bouncy off-ground stride as FAR foot reaches forward & NEAR heel kicks up behind. " +
        "Row 2 (FAR leg & NEAR arm forward — exact opposite of Row 1, do NOT repeat Row 1): " +
        "Frame 5 = FAR foot landing slightly ahead, NEAR arm pumping forward, FAR arm swung back; " +
        "Frame 6 = cushioned down-pose on FAR leg, NEAR heel kicking up behind, arms passing torso; " +
        "Frame 7 = energetic push-off from FAR leg, NEAR knee driving forward, FAR arm swinging forward; " +
        "Frame 8 = light bouncy off-ground stride as NEAR foot reaches forward ready to land directly into Frame 1 (MUST NOT duplicate Frame 1 or Frame 4). " +
        "Keep apparent body scale and head size strictly constant across all 8 cells."
      : `STRICT SEAMLESS 8-FRAME RUN CYCLE (going ${dirWord}, Row 2 MUST be the opposite leg phase of Row 1, NO duplicate frames, Frame 8 flows directly into Frame 1): ` +
        "Frame 1 = NEAR leg forward contact; Frame 2 = weight on NEAR leg; Frame 3 = NEAR leg push-off, FAR knee forward; Frame 4 = FAR leg swinging forward; " +
        "Frame 5 = FAR leg forward contact; Frame 6 = weight on FAR leg; Frame 7 = FAR leg push-off, NEAR knee forward; Frame 8 = NEAR leg swinging forward ready to land into Frame 1 (MUST NOT duplicate Frame 1 or Frame 4). " +
        "Keep apparent body scale, head size, and baseline strictly constant across all 8 cells."
    : `STRICT SEAMLESS LOOP CONTINUITY: Frame 1 (top-left) starts from a calm balanced pose, middle frames progress smoothly with even timing increments, and Frame ${layout.frames} is the exact penultimate transition step that flows directly back into Frame 1 with ZERO jump and ZERO duplicate of Frame 1. Keep apparent body scale, head size, and baseline strictly constant across all ${layout.frames} cells.`;

  const gridRules =
    `Strict ${layout.cols}x${layout.rows} animation sprite sheet (${layout.cols} columns x ${layout.rows} rows = ${layout.frames} evenly spaced equal square cells, ${layout.aspectLabel}). ` +
    "NO grid lines, NO borders, NO text, NO numbers, NO ground shadow, NO speed lines, NO floating icons or motion arcs, clean solid white/removable background. " +
    `IDENTICAL fixed camera angle, IDENTICAL lighting, IDENTICAL body scale and bottom-center alignment across all ${layout.frames} frames, ` +
    "generous 20% empty safety margin on all 4 sides of every cell so head, ears, hands, paws, and tail are NEVER clipped. " +
    cycleRule;

  const identityRule =
    style === "realistic"
      ? species === "kid"
        ? `Photorealistic studio cutout photography of the EXACT same real child from ALL reference photo(s) (${breed || "cute child"}). If any reference photo matches the target state/expression (such as a sleeping/eyes-closed photo for sleeping), prioritize that photo for exact face shape, cheek roundness, eyelashes, nose, and lips; keep the consistent signature outfit from the clearest full-body reference. Preserve 100% identical real facial geometry, natural real-life head-to-body proportions (NEVER enlarge the head into an oversized big-head/bobblehead ratio), chubby cheek proportions, hairline, skin tone, and clothing in EVERY cell — NEVER elongate the face, NEVER replace with a generic baby face.`
        : `Photorealistic 3D-volumetric studio cutout photography of the EXACT same real individual pet from the reference photo(s) (${breed || species}). Preserve 100% exact asymmetric fur markings, face patches, ear shape, eye color, nose color, whisker pattern, and body proportions — NOT cartoon, NOT 3D toy.`
      : species === "kid"
      ? `Faithful soft cute 2.5D studio cutout illustration clearly recognizable as the EXACT same child from the reference photo(s) (${breed || "cute child"}), preserving exact hairstyle, facial likeness, smile, and outfit.`
      : `Faithful soft cute studio cutout illustration of the EXACT same pet from the reference photo(s) (${breed || species}), preserving exact fur markings, ear shape, eye color, and collar.`;

  return `${gridRules} Subject: ${identityRule} Action: ${action.englishName} (${displayName}) — ${layout.frames}-frame smooth consecutive animation sequence: ${motionDesc}.`;
}

/**
 * Generates a ready-to-paste green-screen image-to-video prompt tailored for
 * Kling (可灵), Jimeng (即梦), Hailuo (海螺), Veo, Runway, Sora, etc.
 * Videos generated with this prompt can be directly imported via "导入视频/GIF" for 1-click transparent WebP conversion.
 */
export function buildExternalVideoPrompt(params: {
  actionId: PetActionId;
  species: PetSpecies;
  style?: RenderStyle;
  petName: string;
  breed: string;
}): string {
  const { actionId, species, style = "realistic", breed } = params;
  const action = ACTION_MAP[actionId];
  const displayName = getActionDisplayName(action, species);
  const motionEn =
    species === "kid"
      ? KID_ACTION_PROMPTS[actionId] ?? action.imagePrompt
      : action.imagePrompt;
  const motionZh = getActionDescription(action, species);

  const styleEn =
    style === "realistic"
      ? species === "kid"
        ? "Photorealistic high-definition video of the EXACT same real child from the reference image, preserving 100% identical face, hairstyle, skin tone, and outfit."
        : "Photorealistic high-definition video of the EXACT same real pet from the reference image, preserving 100% identical fur markings, eye color, and proportions."
      : "High-consistency cute stylized animation preserving the exact likeness and colors from the reference image.";

  return [
    `【动作：${displayName} (${action.englishName})】`,
    `中文提示词：保持参考图中「${breed || (species === "kid" ? "小朋友" : "宠物")}」的五官/外貌/服饰100%一致，${motionZh}。动作自然流畅并平滑回到起始姿势以便循环。纯亮绿幕背景（#00FF00），固定机位无任何推拉摇移运镜，主体完整居中且四周留白充足，无地面投影，光线柔和均匀。`,
    ``,
    `English Prompt (Kling / Jimeng / Hailuo / Veo / Runway):`,
    `${styleEn} Action: ${motionEn}, smooth natural lifelike motion that seamlessly returns to the starting pose for looping. Solid uniform bright chroma-key green screen background (#00FF00), locked static tripod camera with ZERO camera movement, full body centered with generous empty margin on all sides, no floor shadow, clean soft studio lighting, 3-5 seconds.`,
  ].join("\n");
}
