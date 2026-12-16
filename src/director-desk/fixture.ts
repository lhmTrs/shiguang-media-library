// 合成样例数据：只用于前端第一批自测和演示，内容全部虚构，不来自任何真实项目。
// 结构照需求样例：24fps、529 帧（画面止于 22.042 秒），八镜；镜 7 实片 F375–F457（区间 [375, 458)）。
// 镜 1–4 只有计划时段（按计划估算），镜 5–8 的切点已核准。镜 3 缺提示词、镜 8 缺分镜，用来检查“缺”的标法。
import type {DeskData, DeskShot, DeskText} from './types';

const snap = (version: string, text: string): DeskText => ({text, version, origin: 'snapshot', verified: true});
const board = (text: string) => snap('分镜 v0.3', text);
const prompt = (text: string) => snap('提示词 v2.2', text);

const shots: DeskShot[] = [
  {shotKey: 'sb-01', number: '1', title: '入院', intent: '先交代院子的空间，人物停在石阶前。', plan: {startTime: 0, endTime: 2.5},
    storyboard: board('远景，固定机位。\n人物从画左走进院子，停在石阶前，背对镜头。\n声音：雨声，脚步。\n切点：人物站定后切。'),
    prompt: prompt('Wide static shot. A figure in a grey coat walks in from frame left into a small courtyard and stops right in front of the stone steps, back to camera. Light rain.'),
    notes: [
      {id: 'n1', author: '审片人甲', kind: 'seen', text: '人物停在院门口，没有走到石阶前，离石阶还有一段距离。', time: 1.8, createdAt: '2026-12-16T05:40:00Z'},
      {id: 'n2', author: '审片人甲', kind: 'cause', text: '推测：提示词只写了“stops in front of the steps”，没给距离参照。', createdAt: '2026-12-16T05:41:00Z'},
    ]},
  {shotKey: 'sb-02', number: '2', title: '抬头', intent: null, plan: {startTime: 2.5, endTime: 5},
    storyboard: board('中景，缓推。\n人物抬头看向屋檐，雨水顺檐滴落。\n声音：滴水声加重。'),
    prompt: prompt('Medium shot, slow push in. The figure looks up at the eaves; rain drips from the roof edge.'), notes: []},
  {shotKey: 'sb-03', number: '3', title: '檐下', intent: '让观众先看到檐下的东西，再看到人物的反应。', plan: {startTime: 5, endTime: 8},
    storyboard: board('近景，摇镜。\n从檐角摇到檐下挂着的旧灯笼。\n声音：风声。'),
    prompt: null, notes: []},
  {shotKey: 'sb-04', number: '4', title: '对视', intent: null, plan: {startTime: 8, endTime: 11},
    storyboard: board('特写，固定。\n人物侧脸，眼神从灯笼移向门内。'),
    prompt: prompt('Close-up, static. Side profile of the figure; eyes move from the lantern toward the doorway.'),
    notes: [{id: 'n3', author: '执行者乙', kind: 'seen', text: '眼神方向对，但转头比计划早半秒。', time: 9.2, createdAt: '2026-12-16T05:44:00Z'}]},
  {shotKey: 'sb-05', number: '5', title: '门开', intent: null, plan: {startTime: 11, endTime: 12.5},
    storyboard: board('中景，固定。\n门从里面推开一道缝，透出暖光。'),
    prompt: prompt('Medium shot, static. The door is pushed open a crack from inside; warm light spills out.'), notes: []},
  {shotKey: 'sb-06', number: '6', title: '过肩', intent: '用过肩把观众放到人物身后。', plan: {startTime: 12.5, endTime: 14.5},
    storyboard: board('过肩中景，固定。\n从人物肩后看向门缝，门缝里有影子晃过。\n切点：影子消失时切。'),
    prompt: prompt('Over-the-shoulder medium shot from behind the figure, looking at the door gap. A shadow passes inside.'),
    notes: [{id: 'n4', author: '审片人甲', kind: 'seen', text: '过肩比计划长，一直持续到 15 秒以后。', time: 15.25, createdAt: '2026-12-16T05:46:00Z'}]},
  {shotKey: 'sb-07', number: '7', title: '烟起', intent: '烟散开时人物和门缝同框，交代两者的位置关系。', plan: {startTime: 14.5, endTime: 18.5},
    storyboard: board('全景，缓拉。\n门缝里涌出一股白烟，烟散开后人物和门缝同框。\n声音：低频闷响。\n切点：烟完全散开后切。'),
    prompt: prompt('Full shot, slow pull back. White smoke pours out of the door gap; as it clears, the figure and the glowing gap share the frame. Low rumble.'),
    notes: [
      {id: 'n5', author: '审片人甲', kind: 'seen', text: '烟散开在 18 秒左右，人物和门缝确实同框。', frame: 433, time: 18.042, createdAt: '2026-12-16T05:48:00Z'},
      {id: 'n6', author: '执行者乙', kind: 'cause', text: '推测：前一镜过肩拖长，把这一镜挤短了。', createdAt: '2026-12-16T05:49:00Z'},
    ]},
  {shotKey: 'sb-08', number: '8', title: '进门', intent: null, plan: {startTime: 18.5, endTime: 22},
    storyboard: null,
    prompt: prompt('Medium wide, handheld. The figure steps through the door into the warm light.'), notes: []},
];

const planned = (key: string, start: number, end: number) => ({key, cutStatus: 'estimated' as const, plan: {startTime: start, endTime: end}});
const verified = (key: string, startFrame: number, endFrame: number) => ({key, cutStatus: 'verified' as const, startFrame, endFrame});

/** 内置合成样例；测试可在 window.__shiguangDirectorDeskFixture 里换掉帧时间表等字段。 */
export function builtInFixture(videoId: string, contentKey: string): DeskData {
  return {
    source: 'fixture', videoId, contentKey,
    timeline: {mode: 'cfr', verified: true, fpsNum: 24, fpsDen: 1, frameCount: 529},
    promptSplit: 'per-shot', wholePrompt: null,
    sharedConstraints: snap('提示词 v2.2', '全片共用：16:9，傍晚冷色调，细雨，不出现任何文字或标志。人物服装全片一致：灰色长外套。'),
    provenance: {verifiedBy: '合成样例', verifiedAt: '2026-12-16T05:30:00Z'},
    shots,
    segments: [
      {...planned('s1', 0, 2.5), shotKeys: ['sb-01'], label: '入院'},
      {...planned('s2', 2.5, 5), shotKeys: ['sb-02'], label: '抬头'},
      {...planned('s3', 5, 8), shotKeys: ['sb-03'], label: '檐下'},
      {...planned('s4', 8, 11), shotKeys: ['sb-04'], label: '对视'},
      {...verified('s5', 264, 310), shotKeys: ['sb-05'], label: '门开'},
      {...verified('s6', 310, 375), shotKeys: ['sb-06'], label: '过肩'},
      {...verified('s7', 375, 458), shotKeys: ['sb-07'], label: '烟起'},
      {...verified('s8', 458, 529), shotKeys: ['sb-08'], label: '进门'},
    ],
  };
}
