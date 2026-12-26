/* 地球漫游 · Earth Explorer
 * three.js r155 · 卫星影像: Esri World Imagery · 高程: Open-Meteo
 * 一个在手机上跑的「真实地球」第一人称探索 demo：真实地形 + 卫星影像 + 昼夜光照 + 程序化动植物
 */
(function () {
'use strict';

const T = THREE;
const DEG = Math.PI / 180;
const EYE = 1.7;               // 步行眼高（米）

/* ------------------------------------------------------------------ *
 *  小工具
 * ------------------------------------------------------------------ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const el = (id) => document.getElementById(id);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// 用 Object3D 凑一个 4x4 矩阵
const _tmpObj = new T.Object3D();
function mat4(px, py, pz, rx, ry, rz, sx, sy, sz, order) {
  _tmpObj.position.set(px, py, pz);
  _tmpObj.rotation.order = order || 'XYZ';
  _tmpObj.rotation.set(rx || 0, ry || 0, rz || 0);
  _tmpObj.scale.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
  _tmpObj.updateMatrix();
  return _tmpObj.matrix.clone();
}

// 合并若干几何体（只要 position + normal）
function mergeGeoms(parts) {
  let total = 0;
  const list = [];
  for (const p of parts) {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (p.m) g.applyMatrix4(p.m);
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (g.attributes.tangent) g.deleteAttribute('tangent');
    list.push(g);
    total += g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let off = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, off * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, off * 3);
    off += g.attributes.position.count;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

function disposeObj(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    }
  });
}

/* ------------------------------------------------------------------ *
 *  数据：六个真实地点
 * ------------------------------------------------------------------ */
const PLACES = [
  {
    id: 'amazon', name: '亚马逊雨林', emoji: '🌴', lat: -3.4653, lon: -62.2159, size: 2000, hour: 9,
    blurb: '地球最大的热带雨林，横跨 9 个国家，被叫作“地球之肺”。',
    facts: [
      '亚马逊雨林面积约 550 万平方公里，约等于半个中国。',
      '亚马逊河的流量世界第一，超过第二到第十名的总和。',
      '地球上约十分之一的已知物种生活在这里。'
    ],
    flora: [
      { name: '吉贝', latin: 'Ceiba pentandra', emoji: '🌳', kind: 'emergent', count: 90, color: '#5a8a3c', minScale: 0.8, maxScale: 1.15,
        facts: ['能长到 60–70 米，比周围树冠高出一整层，叫“林冠突现树”。', '树干底部会长出巨大的板状根，像墙一样撑住高大的身体。', '种子带着棉絮状的毛，靠风传播。'] },
      { name: '巴西坚果树', latin: 'Bertholletia excelsa', emoji: '🌰', kind: 'broadleaf', count: 500, color: '#3f7a35', minScale: 0.75, maxScale: 1.2,
        facts: ['果实是足球大小、外壳极硬的蒴果，只有刺豚鼠能啃开。', '一棵树可以活上千年。', '果实成熟会从几十米高处掉下来，捡坚果要挑时候。'] },
      { name: '龟背竹', latin: 'Monstera deliciosa', emoji: '🌿', kind: 'shrub', count: 1400, color: '#4d8f3a', minScale: 0.7, maxScale: 1.2,
        facts: ['叶子上的孔洞和裂口是“通风口”，能让风穿过，减少被吹破的风险。', '它是攀援植物，会爬上树干去争取阳光。'] }
    ],
    fauna: [
      { name: '美洲豹', latin: 'Panthera onca', emoji: '🐆', kind: 'quad', color: '#d9a13c', size: 1.9, count: 2, ears: true,
        facts: ['美洲最大的猫科动物，会游泳，常在水边伏击凯门鳄。', '咬合力大到能直接咬穿猎物的头骨。', '每只美洲豹的玫瑰斑都不一样，像指纹。'] },
      { name: '巨嘴鸟', latin: 'Ramphastos toco', emoji: '🐦', kind: 'bird', color: '#26282b', size: 0.8, count: 4,
        facts: ['巨大的喙是内部多孔的空心结构，看着重其实很轻。', '喙还能帮它散热。', '它和啄木鸟是亲戚。'] },
      { name: '水豚', latin: 'Hydrochoerus hydrochaeris', emoji: '🦫', kind: 'quad', color: '#8a6b4b', size: 1.2, count: 3,
        facts: ['世界上最大的啮齿动物，体重能到 60 公斤。', '喜欢群居，会游泳，靠潜水躲避捕食者。', '脾气很好，很多鸟兽喜欢跟着它。'] }
    ]
  },
  {
    id: 'everest', name: '珠穆朗玛峰', emoji: '🏔️', lat: 27.9881, lon: 86.9250, size: 3600, hour: 11,
    blurb: '地球最高点，海拔 8848.86 米，在中国与尼泊尔边境。',
    facts: [
      '珠穆朗玛峰海拔 8848.86 米（2020 年中尼联合公布）。',
      '它每年还在以几毫米的速度缓慢长高。',
      '峰顶气温可以低到 -60℃。'
    ],
    flora: [
      { name: '高山雪绒花', latin: 'Leontopodium', emoji: '🌸', kind: 'shrub', count: 300, color: '#cfd6bd', minScale: 0.5, maxScale: 0.9, maxSlope: 1.0,
        facts: ['浑身覆盖白色绒毛，像穿了件毛衣，能抵御强紫外线和寒冷。', '常长在 2000 米以上的石缝里。'] },
      { name: '垫状植物', latin: 'Pulvinate plant', emoji: '🌱', kind: 'shrub', count: 500, color: '#8fa06a', minScale: 0.45, maxScale: 0.8, maxSlope: 1.0,
        facts: ['紧贴地面长成一团，挡住狂风、保存热量。', '长得极慢，一棵能活上百年。'] }
    ],
    fauna: [
      { name: '雪豹', latin: 'Panthera uncia', emoji: '🐆', kind: 'quad', color: '#d9d5cc', size: 1.9, count: 2, ears: true,
        facts: ['生活在海拔 3000–5000 米的高山，被称为“雪山之王”。', '又粗又长的尾巴能保持平衡，睡觉时还能盖住口鼻保暖。', '它不会吼叫，只会呼噜和嘶吼。'] },
      { name: '岩羊', latin: 'Pseudois nayaur', emoji: '🐐', kind: 'quad', color: '#8c7b62', size: 1.3, count: 5,
        facts: ['能在近乎垂直的岩壁上行走，蹄子中间有软垫，像吸盘一样抓地。', '主要吃高山草甸，是雪豹的主要猎物。'] }
    ]
  },
  {
    id: 'sahara', name: '撒哈拉沙漠', emoji: '🏜️', lat: 23.4162, lon: 25.6628, size: 2400, hour: 13,
    blurb: '世界最大的热沙漠，白天地表能烤到 70℃。',
    facts: [
      '撒哈拉面积约 900 万平方公里，差不多是一个中国。',
      '风把撒哈拉的沙尘吹过大西洋，给亚马逊雨林送去养分。',
      '白天可以超过 50℃，夜里又能降到 0℃ 以下。'
    ],
    flora: [
      { name: '椰枣树', latin: 'Phoenix dactylifera', emoji: '🌴', kind: 'palm', count: 90, color: '#5f8f45', minScale: 0.8, maxScale: 1.15,
        facts: ['是沙漠绿洲的“生命树”，椰枣糖分高、能长期保存。', '根系能扎到地下 20 米去找水。'] },
      { name: '骆驼刺', latin: 'Alhagi', emoji: '🌿', kind: 'shrub', count: 700, color: '#8a9955', minScale: 0.6, maxScale: 1.0,
        facts: ['根系能钻进地下十几米，找到深层的地下水。', '是骆驼在戈壁上重要的食物。'] }
    ],
    fauna: [
      { name: '单峰骆驼', latin: 'Camelus dromedarius', emoji: '🐫', kind: 'quad', color: '#c9a76a', size: 2.4, count: 3, hump: true, neck: true,
        facts: ['驼峰里存的是脂肪，不是水。', '就算脱水 30% 也能活下来。', '脚掌又宽又大，踩在沙子上不容易陷下去。'] },
      { name: '耳廓狐', latin: 'Vulpes zerda', emoji: '🦊', kind: 'quad', color: '#e8d3a6', size: 0.75, count: 4, ears: true,
        facts: ['一对大耳朵既能散热，也能听见沙下的虫子。', '是犬科里最小的动物之一，体重只有 1 公斤左右。'] }
    ]
  },
  {
    id: 'canyon', name: '大峡谷', emoji: '🏞️', lat: 36.1069, lon: -112.1129, size: 2600, hour: 17,
    blurb: '科罗拉多河花了几百万年切开的大峡谷，岩层像一本地球日记。',
    facts: [
      '大峡谷长约 446 公里，最深处约 1800 米。',
      '峡谷里最老的岩石有近 20 亿年历史。',
      '岩层从下往上记录着不同地质年代，像一摞书。'
    ],
    flora: [
      { name: '西黄松', latin: 'Pinus ponderosa', emoji: '🌲', kind: 'conifer', count: 400, color: '#3c6b3f', minScale: 0.8, maxScale: 1.25,
        facts: ['能长到 50 米，是北美西部针叶林的主角之一。', '厚厚的树皮能扛住林火。'] },
      { name: '巨人柱仙人掌', latin: 'Carnegiea gigantea', emoji: '🌵', kind: 'cactus', count: 100, color: '#5d7f4a', minScale: 0.8, maxScale: 1.3,
        facts: ['能长到 12 米高、长出上百条“手臂”，能活 150 年以上。', '下雨时像海绵一样吸饱水，之后几个月可以不喝水。'] }
    ],
    fauna: [
      { name: '加州神鹫', latin: 'Gymnogyps californianus', emoji: '🦅', kind: 'bird', color: '#1c1c1e', size: 1.7, count: 2,
        facts: ['北美最大的陆生鸟，翼展能到 3 米。', '曾经只剩 20 多只，靠人工繁殖才重返野外。'] },
      { name: '骡鹿', latin: 'Odocoileus hemionus', emoji: '🦌', kind: 'quad', color: '#8b7455', size: 1.4, count: 4, ears: true,
        facts: ['大大的耳朵能听清远处的动静，也能散热。', '雄鹿长角，角每年脱落再重新长。'] }
    ]
  },
  {
    id: 'huangshan', name: '黄山', emoji: '⛰️', lat: 30.1341, lon: 118.1674, size: 2000, hour: 15,
    blurb: '花岗岩峰林、奇松和云海，“五岳归来不看山，黄山归来不看岳”。',
    facts: [
      '黄山最高峰莲花峰海拔 1864 米。',
      '黄山“四绝”：奇松、怪石、云海、温泉。',
      '这里的峰林大约在 1 亿年前的岩浆活动里形成。'
    ],
    flora: [
      { name: '黄山松', latin: 'Pinus hwangshanensis', emoji: '🌲', kind: 'pine', count: 500, color: '#3b6b45', minScale: 0.85, maxScale: 1.3,
        facts: ['多长在花岗岩缝里，被山风吹得枝干横斜，就是“迎客松”那种姿态。', '细长的松针能减少水分蒸发，适应山顶的强风。'] },
      { name: '黄山杜鹃', latin: 'Rhododendron', emoji: '🌺', kind: 'shrub', count: 700, color: '#7a9a52', minScale: 0.6, maxScale: 1.0,
        facts: ['海拔 1000 米以上开花，是黄山春末的主角。'] }
    ],
    fauna: [
      { name: '黄山短尾猴', latin: 'Macaca thibetana', emoji: '🐒', kind: 'quad', color: '#8a7a66', size: 1.0, count: 3,
        facts: ['尾巴很短，是黄山一带特有的猕猴属动物。', '群居，吃果实、嫩叶和昆虫。'] },
      { name: '黑麂', latin: 'Muntiacus crinifrons', emoji: '🦌', kind: 'quad', color: '#4d3b2c', size: 1.1, count: 2,
        facts: ['中国特有物种，额头有一撮长毛。', '受惊时会发出像狗叫一样的声音。'] }
    ]
  },
  {
    id: 'iceland', name: '冰岛 · 兰德曼纳劳卡', emoji: '🌋', lat: 63.9922, lon: -19.0569, size: 2400, hour: 14,
    blurb: '冰岛高地的彩色流纹岩山脉，站在两大板块的裂缝上。',
    facts: [
      '兰德曼纳劳卡以彩色流纹岩闻名，被称为“高地七彩山”。',
      '冰岛正在大西洋中脊上，是欧亚板块和北美板块的分界。',
      '夏天有极昼，冬天有极光。'
    ],
    flora: [
      { name: '矮桦', latin: 'Betula pubescens', emoji: '🌳', kind: 'shrub', count: 400, color: '#6d8a4e', minScale: 0.6, maxScale: 1.1,
        facts: ['森林被砍光后，冰岛用桦树来恢复植被。'] },
      { name: '苔藓', latin: 'Bryophyte', emoji: '🌿', kind: 'shrub', count: 900, color: '#6f8b46', minScale: 0.45, maxScale: 0.8, maxSlope: 1.2,
        facts: ['熔岩冷却后最先长出来的就是苔藓，一年才长几毫米。', '踩坏一片苔藓要几十年才能恢复。'] }
    ],
    fauna: [
      { name: '冰岛马', latin: 'Equus caballus', emoji: '🐴', kind: 'quad', color: '#a97c55', size: 1.9, count: 5, neck: true,
        facts: ['在冰岛独自繁衍了一千多年，血统非常纯。', '有独特的“第五种步态” tölt，跑起来特别稳。'] },
      { name: '北极狐', latin: 'Vulpes lagopus', emoji: '🦊', kind: 'quad', color: '#d8d8d8', size: 0.85, count: 2, ears: true,
        facts: ['冬天毛色雪白，夏天变成灰褐色，和苔原融在一起。', '冰岛唯一的本土陆生哺乳动物。'] }
    ]
  }
];

// 自定义坐标时的通用物种池
const GENERIC_SETS = {
  rainforest: {
    flora: [
      { name: '热带阔叶树', emoji: '🌳', kind: 'emergent', count: 250, color: '#4f8a3a', facts: ['热带雨林里的乔木可以长到几十米高。', '高矮错落的树冠让阳光被层层利用。'] },
      { name: '灌木丛', emoji: '🌿', kind: 'shrub', count: 700, color: '#4d8f3a', facts: ['灌木是雨林下层最拥挤的住客。'] }
    ],
    fauna: [
      { name: '热带鸟类', emoji: '🐦', kind: 'bird', color: '#2a5a4a', size: 0.8, count: 4, facts: ['热带雨林的鸟种类占全世界的很大一部分。'] },
      { name: '小型哺乳动物', emoji: '🐾', kind: 'quad', color: '#8a6b4b', size: 1.0, count: 3, facts: ['它们多以果实、树叶和昆虫为食。'] }
    ]
  },
  desert: {
    flora: [
      { name: '耐旱灌木', emoji: '🌿', kind: 'shrub', count: 600, color: '#8a9955', facts: ['沙漠植物的根往往比身子还长。'] },
      { name: '沙漠仙人掌', emoji: '🌵', kind: 'cactus', count: 100, color: '#5d7f4a', facts: ['茎里能储水，叶子退化成刺来减少蒸发。'] }
    ],
    fauna: [
      { name: '沙漠蜥蜴', emoji: '🦎', kind: 'quad', color: '#b09a6a', size: 0.5, count: 4, facts: ['沙漠动物常躲在阴凉处，白天很少活动。'] },
      { name: '荒漠狐狸', emoji: '🦊', kind: 'quad', color: '#d8c39a', size: 0.8, count: 2, ears: true, facts: ['大耳朵是散热器。'] }
    ]
  },
  alpine: {
    flora: [
      { name: '高山草甸', emoji: '🌱', kind: 'shrub', count: 500, color: '#9aa67a', maxSlope: 1.0, facts: ['高海拔地区生长期短，植物都长得矮小。'] }
    ],
    fauna: [
      { name: '高山岩羊', emoji: '🐐', kind: 'quad', color: '#8c7b62', size: 1.2, count: 4, facts: ['蹄子像吸盘，能在陡峭岩壁上走。'] }
    ]
  },
  temperate: {
    flora: [
      { name: '阔叶树', emoji: '🌳', kind: 'broadleaf', count: 400, color: '#4a7a3a', facts: ['温带森林的常见树种，秋天会落叶。'] },
      { name: '灌木', emoji: '🌿', kind: 'shrub', count: 600, color: '#5c8a45', facts: ['灌木给很多小动物提供躲藏的地方。'] }
    ],
    fauna: [
      { name: '赤狐', emoji: '🦊', kind: 'quad', color: '#b46a3a', size: 1.1, count: 2, ears: true, facts: ['赤狐适应力很强，城市边缘也能见到。'] },
      { name: '小鸟', emoji: '🐦', kind: 'bird', color: '#5a4a3a', size: 0.5, count: 4, facts: ['鸟类是森林里传播种子的重要帮手。'] }
    ]
  }
};

/* ------------------------------------------------------------------ *
 *  全局状态
 * ------------------------------------------------------------------ */
let renderer, scene, camera;
let sun, hemi, skyMesh, stars, sunDisc, skyMat;
const sunDir = new T.Vector3(0.4, 0.8, 0.3).normalize();
const clock = new T.Clock();
const raycaster = new T.Raycaster();
const keys = {};
const joy = { x: 0, y: 0 };

let siteRoot = null;       // 当前地点的全部对象
let terrain = null;        // { place, heights, N, size, heightAt, slopeAt, minH, maxH, mesh }
let vegGroup = null;
let animalGroup = null;
let animals = [];
let loadSeq = 0;

const state = {
  place: null,
  mode: 'walk',      // walk | fly
  run: false,
  quality: 'mid',
  hour: 10,
  yaw: 0, pitch: 0,
  flyUp: false, flyDown: false,
  spawn: { x: 0, z: 0 }
};

const C = {
  nightTop: new T.Color(0x03060f), nightHor: new T.Color(0x0b1626),
  dayTop: new T.Color(0x2a6cc9), dayHor: new T.Color(0xbedaf3),
  duskHor: new T.Color(0xff7a33), duskTop: new T.Color(0x3a3470),
  sunDay: new T.Color(0xfff1d8), sunDusk: new T.Color(0xffab66)
};
const _colA = new T.Color(), _colB = new T.Color(), _vec = new T.Vector3();

/* ------------------------------------------------------------------ *
 *  初始化
 * ------------------------------------------------------------------ */
function initScene() {
  renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;
  el('app').appendChild(renderer.domElement);

  scene = new T.Scene();
  scene.fog = new T.FogExp2(0x9fc4e8, 0.00015);

  camera = new T.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.25, 60000);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 60, 0);

  hemi = new T.HemisphereLight(0xbcd4ff, 0x3a3326, 0.5);
  scene.add(hemi);

  sun = new T.DirectionalLight(0xfff2dd, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 1.5;
  scene.add(sun);
  scene.add(sun.target);

  // 天空球（跟着相机走）
  skyMat = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: {
      topColor: { value: new T.Color(0x2a6cc9) },
      horizonColor: { value: new T.Color(0xbedaf3) },
      sunColor: { value: new T.Color(0xfff1d8) },
      sunDir: { value: sunDir.clone() }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = pow(clamp(d.y, 0.0, 1.0), 0.45);
        vec3 col = mix(horizonColor, topColor, h);
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * pow(s, 24.0) * 0.25;
        col += sunColor * pow(s, 700.0) * 1.6;
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  skyMesh = new T.Mesh(new T.SphereGeometry(30000, 32, 16), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  // 星空
  const starCount = 1000;
  const sp = new Float32Array(starCount * 3);
  const srng = mulberry32(20241226);
  for (let i = 0; i < starCount; i++) {
    const u = srng() * 2 - 1;
    const th = srng() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    sp[i * 3] = Math.cos(th) * r * 28000;
    sp[i * 3 + 1] = Math.abs(u) * 28000;
    sp[i * 3 + 2] = Math.sin(th) * r * 28000;
  }
  const sg = new T.BufferGeometry();
  sg.setAttribute('position', new T.BufferAttribute(sp, 3));
  stars = new T.Points(sg, new T.PointsMaterial({
    color: 0xffffff, size: 1.7, sizeAttenuation: false,
    transparent: true, opacity: 0, depthWrite: false, fog: false
  }));
  stars.frustumCulled = false;
  scene.add(stars);

  // 太阳圆盘
  sunDisc = new T.Mesh(new T.SphereGeometry(260, 16, 12),
    new T.MeshBasicMaterial({ color: 0xfff6d8, fog: false }));
  sunDisc.frustumCulled = false;
  scene.add(sunDisc);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

/* ------------------------------------------------------------------ *
 *  太阳 / 天空 / 光照
 * ------------------------------------------------------------------ */
function updateSun(hour) {
  const a = (hour / 24) * Math.PI * 2 - Math.PI / 2;
  const elev = Math.sin(a);
  sunDir.set(Math.cos(a), elev, 0.3).normalize();

  const day = smoothstep(-0.12, 0.2, elev);
  const sunOn = smoothstep(-0.05, 0.12, elev);
  const dk = clamp(1 - Math.abs(elev) / 0.3, 0, 1) * (elev > -0.25 ? 1 : 0);

  const top = _colA.copy(C.nightTop).lerp(C.dayTop, day).lerp(C.duskTop, dk * 0.4);
  const hor = _colB.copy(C.nightHor).lerp(C.dayHor, day).lerp(C.duskHor, dk * 0.8);

  skyMat.uniforms.topColor.value.copy(top);
  skyMat.uniforms.horizonColor.value.copy(hor);
  skyMat.uniforms.sunDir.value.copy(sunDir);
  skyMat.uniforms.sunColor.value.copy(C.sunDay);

  scene.fog.color.copy(hor);
  hemi.color.copy(top);
  hemi.intensity = 0.12 + 0.55 * day;

  sun.intensity = 2.7 * sunOn;
  sun.color.copy(C.sunDusk).lerp(C.sunDay, smoothstep(0.05, 0.3, elev));
  if (terrain) {
    _vec.set(0, (terrain.minH + terrain.maxH) / 2, 0);
    sun.position.copy(_vec).addScaledVector(sunDir, terrain.size * 1.7);
    sun.target.position.copy(_vec);
    sun.target.updateMatrixWorld();
  }

  stars.material.opacity = (1 - smoothstep(-0.05, 0.15, elev)) * 0.85;
  sunDisc.visible = sunOn > 0.01;

  el('hourText').textContent = String(Math.floor(hour)).padStart(2, '0') + ':' +
    String(Math.floor((hour % 1) * 60)).padStart(2, '0');
}

/* ------------------------------------------------------------------ *
 *  地形数据：高程接口 + 卫星影像
 * ------------------------------------------------------------------ */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJsonRetry(url, tries) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    let res = null;
    try { res = await fetch(url); } catch (e) { last = e; }
    if (res && res.ok) {
      const j = await res.json();
      return j;
    }
    if (res && res.status !== 429 && res.status < 500) throw new Error('接口返回 ' + res.status);
    last = new Error(res ? '接口被限流（429）' : '网络错误');
    const ra = res ? parseFloat(res.headers.get('retry-after') || '0') : 0;
    const wait = Math.min(9000, ra > 0 ? ra * 1000 + 200 : 1000 * Math.pow(2, i));
    await sleep(wait + Math.random() * 400);
  }
  throw last || new Error('请求失败');
}

async function fetchElevationOpenMeteo(points, onProgress) {
  const CHUNK = 100;
  const chunks = [];
  for (let i = 0; i < points.length; i += CHUNK) chunks.push({ start: i, arr: points.slice(i, i + CHUNK) });
  const out = new Array(points.length).fill(NaN);
  let next = 0, done = 0;

  async function worker() {
    while (true) {
      const ci = next++;
      if (ci >= chunks.length) return;
      const { start, arr } = chunks[ci];
      const lat = arr.map((p) => p.lat.toFixed(5)).join(',');
      const lon = arr.map((p) => p.lon.toFixed(5)).join(',');
      const url = 'https://api.open-meteo.com/v1/elevation?latitude=' + lat + '&longitude=' + lon;
      const j = await fetchJsonRetry(url, 3);
      if (!j || !Array.isArray(j.elevation)) throw new Error('高程数据格式异常');
      for (let k = 0; k < arr.length; k++) out[start + k] = j.elevation[k];
      done++;
      if (onProgress) onProgress(done / chunks.length);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

// 备用高程接口（open-elevation）
async function fetchElevationOpenElevation(points, onProgress) {
  const CHUNK = 100;
  const chunks = [];
  for (let i = 0; i < points.length; i += CHUNK) chunks.push({ start: i, arr: points.slice(i, i + CHUNK) });
  const out = new Array(points.length).fill(NaN);
  let done = 0;
  for (const { start, arr } of chunks) {
    const locs = arr.map((p) => p.lat.toFixed(5) + ',' + p.lon.toFixed(5)).join('|');
    const j = await fetchJsonRetry('https://api.open-elevation.com/api/v1/lookup?locations=' + locs, 3);
    if (!j || !Array.isArray(j.results)) throw new Error('备用高程数据格式异常');
    for (let k = 0; k < arr.length; k++) out[start + k] = j.results[k].elevation;
    done++;
    if (onProgress) onProgress(done / chunks.length);
    await sleep(120);
  }
  return out;
}

async function fetchElevation(points, onProgress) {
  let out;
  try {
    out = await fetchElevationOpenMeteo(points, onProgress);
  } catch (e) {
    console.warn('Open-Meteo 高程失败，换备用接口：', e && e.message);
    out = await fetchElevationOpenElevation(points, onProgress);
  }

  // 清理空值
  let sum = 0, cnt = 0;
  for (const v of out) if (typeof v === 'number' && isFinite(v)) { sum += v; cnt++; }
  const mean = cnt ? sum / cnt : 0;
  for (let i = 0; i < out.length; i++) if (typeof out[i] !== 'number' || !isFinite(out[i])) out[i] = mean;
  return out;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = url;
  });
}

const TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';

function lonToTileX(lon, z) { return (lon + 180) / 360 * Math.pow(2, z); }
function latToTileY(lat, z) {
  const r = lat * DEG;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z);
}

function pickZoom(place) {
  const mpp0 = 156543.03392 * Math.cos(place.lat * DEG);
  const target = place.size / 1100;   // 大约 1100 像素覆盖整个地块
  return clamp(Math.round(Math.log2(mpp0 / target)), 3, 18);
}

async function fetchImagery(bbox, z, onProgress) {
  const x0f = lonToTileX(bbox.west, z), x1f = lonToTileX(bbox.east, z);
  const y0f = latToTileY(bbox.north, z), y1f = latToTileY(bbox.south, z);
  const tx0 = Math.floor(x0f), tx1 = Math.floor(x1f);
  const ty0 = Math.floor(y0f), ty1 = Math.floor(y1f);
  const cols = tx1 - tx0 + 1, rows = ty1 - ty0 + 1;

  const big = document.createElement('canvas');
  big.width = cols * 256; big.height = rows * 256;
  const ctx = big.getContext('2d');
  ctx.fillStyle = '#33453a';
  ctx.fillRect(0, 0, big.width, big.height);

  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push({ tx, ty });
  let idx = 0, done = 0, ok = 0;
  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= jobs.length) return;
      const j = jobs[i];
      try {
        const img = await loadImage(TILE_URL + z + '/' + j.ty + '/' + j.tx);
        ctx.drawImage(img, (j.tx - tx0) * 256, (j.ty - ty0) * 256, 256, 256);
        ok++;
      } catch (e) { /* 单张失败先留底色 */ }
      done++;
      if (onProgress) onProgress(done / jobs.length);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (ok === 0) throw new Error('卫星影像瓦片全部下载失败（检查网络）');

  const sx = (x0f - tx0) * 256, sy = (y0f - ty0) * 256;
  const sw = Math.max(1, (x1f - x0f) * 256), sh = Math.max(1, (y1f - y0f) * 256);
  const out = document.createElement('canvas');
  out.width = Math.round(sw); out.height = Math.round(sh);
  out.getContext('2d').drawImage(big, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out;
}

/* 高程：Mapzen / AWS 公开的 Terrarium 高程瓦片（R*256 + G + B/256 - 32768 米） */
const ELEV_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

function pickElevZoom(place) {
  const mpp0 = 156543.03392 * Math.cos(place.lat * DEG);
  return clamp(Math.round(Math.log2(mpp0 * 320 / place.size)), 8, 15);
}

async function fetchTerrainTiles(place, bbox, onProgress) {
  const z = pickElevZoom(place);
  const x0f = lonToTileX(bbox.west, z), x1f = lonToTileX(bbox.east, z);
  const y0f = latToTileY(bbox.north, z), y1f = latToTileY(bbox.south, z);
  const tx0 = Math.floor(x0f), tx1 = Math.floor(x1f);
  const ty0 = Math.floor(y0f), ty1 = Math.floor(y1f);
  const cols = tx1 - tx0 + 1, rows = ty1 - ty0 + 1;

  const big = document.createElement('canvas');
  big.width = cols * 256; big.height = rows * 256;
  const ctx = big.getContext('2d', { willReadFrequently: true });

  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push({ tx, ty });
  let idx = 0, done = 0, ok = 0;
  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= jobs.length) return;
      const j = jobs[i];
      try {
        const img = await loadImage(ELEV_URL + z + '/' + j.tx + '/' + j.ty + '.png');
        ctx.drawImage(img, (j.tx - tx0) * 256, (j.ty - ty0) * 256, 256, 256);
        ok++;
      } catch (e) { /* 缺块忽略 */ }
      done++;
      if (onProgress) onProgress(done / jobs.length);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (ok === 0) throw new Error('高程瓦片全部下载失败');

  const W = big.width, H = big.height;
  const data = ctx.getImageData(0, 0, W, H).data;
  const hf = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const a = data[i * 4 + 3];
    hf[i] = a === 0 ? 0 : (data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256) - 32768;
  }

  const px0 = (x0f - tx0) * 256, px1 = (x1f - tx0) * 256;
  const py0 = (y0f - ty0) * 256, py1 = (y1f - ty0) * 256;
  const size = place.size;

  function sample(x, zz) {
    const px = px0 + (px1 - px0) * (x / size + 0.5);
    const py = py0 + (py1 - py0) * (zz / size + 0.5);
    const ix = clamp(Math.floor(px), 0, W - 2);
    const iy = clamp(Math.floor(py), 0, H - 2);
    const fx = clamp(px - ix, 0, 1), fy = clamp(py - iy, 0, 1);
    const a = hf[iy * W + ix], b = hf[iy * W + ix + 1];
    const c = hf[(iy + 1) * W + ix], d = hf[(iy + 1) * W + ix + 1];
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  }

  let minH = Infinity, maxH = -Infinity, sum = 0, n = 0;
  for (let j = 0; j < 40; j++) {
    for (let i = 0; i < 40; i++) {
      const h = sample((i / 39 - 0.5) * size, (j / 39 - 0.5) * size);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      sum += h; n++;
    }
  }
  return { sample, minH, maxH, avgH: sum / n, source: 'terrarium z' + z };
}

// 备用：Open-Meteo / open-elevation 的 25×25 网格
async function fetchTerrainGrid(place, onProgress) {
  const N = 25;
  const size = place.size;
  const latSpan = size / 111320;
  const lonSpan = size / (111320 * Math.cos(place.lat * DEG));
  const pts = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      pts.push({
        lat: place.lat + (0.5 - j / (N - 1)) * latSpan,
        lon: place.lon + (i / (N - 1) - 0.5) * lonSpan
      });
    }
  }
  const heights = await fetchElevation(pts, onProgress);
  const sample = makeHeightFn(heights, N, size);
  let minH = Infinity, maxH = -Infinity, sum = 0, n = 0;
  for (const h of heights) { if (h < minH) minH = h; if (h > maxH) maxH = h; sum += h; n++; }
  return { sample, minH, maxH, avgH: sum / n, source: 'open-meteo 网格' };
}

/* ------------------------------------------------------------------ *
 *  站点装载
 * ------------------------------------------------------------------ */
function showLoading(on) { el('loading').classList.toggle('hidden', !on); }
function setLoad(p, sub) {
  el('loadFill').style.width = Math.round(p * 100) + '%';
  if (sub !== undefined) el('loadSub').textContent = sub;
}

async function loadPlace(place) {
  const seq = ++loadSeq;
  state.place = place;
  state.hour = place.hour === undefined ? 10 : place.hour;
  el('hourRange').value = state.hour;
  el('placeName').textContent = place.name;
  closeCard();
  el('loadErr').textContent = '';
  el('retryBtn').style.display = 'none';
  showLoading(true);
  el('loadTitle').textContent = '正在载入 · ' + place.name;
  setLoad(0.02, '准备数据…');

  try {
    const size = place.size;
    const latSpan = size / 111320;
    const lonSpan = size / (111320 * Math.cos(place.lat * DEG));
    const bbox = {
      north: place.lat + latSpan / 2, south: place.lat - latSpan / 2,
      west: place.lon - lonSpan / 2, east: place.lon + lonSpan / 2
    };

    let hf;
    try {
      hf = await fetchTerrainTiles(place, bbox, (v) => {
        if (seq === loadSeq) setLoad(0.03 + v * 0.42, '拉取地形高程瓦片…');
      });
    } catch (e) {
      console.warn('高程瓦片失败，改用备用高程接口：', e && e.message);
      hf = await fetchTerrainGrid(place, (v) => {
        if (seq === loadSeq) setLoad(0.03 + v * 0.42, '拉取地形高程…（备用接口）');
      });
    }
    if (seq !== loadSeq) return;

    // 自定义地点：按高程/纬度自动挑一套物种
    if (place.autoBiome) applyAutoBiome(place, hf.avgH);

    const z = pickZoom(place);
    const canvas = await fetchImagery(bbox, z, (v) => {
      if (seq === loadSeq) setLoad(0.45 + v * 0.45, '下载卫星影像…（Esri）');
    });
    if (seq !== loadSeq) return;

    setLoad(0.95, '生成地形与动植物…');
    await new Promise((r) => setTimeout(r, 30));
    if (seq !== loadSeq) return;

    buildSite(place, hf, canvas, latSpan, lonSpan);
    setLoad(1, '');
    setTimeout(() => { if (seq === loadSeq) showLoading(false); }, 120);
    const hint = el('hint');
    hint.style.opacity = 1;
    clearTimeout(loadPlace._hintTimer);
    loadPlace._hintTimer = setTimeout(() => { hint.style.opacity = 0; }, 11000);
  } catch (err) {
    if (seq !== loadSeq) return;
    el('loadErr').textContent = '加载失败：' + (err && err.message ? err.message : err) + '。检查网络后可以重试。';
    el('retryBtn').style.display = 'block';
    el('loadSub').textContent = '';
    console.error(err);
  }
}

function applyAutoBiome(place, avg) {
  let set;
  if (avg > 3000) set = GENERIC_SETS.alpine;
  else if (Math.abs(place.lat) < 15) set = GENERIC_SETS.rainforest;
  else if (Math.abs(place.lat) < 33) set = GENERIC_SETS.desert;
  else set = GENERIC_SETS.temperate;
  place.flora = JSON.parse(JSON.stringify(set.flora));
  place.fauna = JSON.parse(JSON.stringify(set.fauna));
  place.biomeNote = '按纬度和海拔自动匹配的植被（示意）。';
}

function makeHeightFn(heights, N, size) {
  return function (x, z) {
    const fi = clamp((x / size + 0.5) * (N - 1), 0, N - 1);
    const fj = clamp((z / size + 0.5) * (N - 1), 0, N - 1);
    const i0 = Math.floor(fi), j0 = Math.floor(fj);
    const i1 = Math.min(i0 + 1, N - 1), j1 = Math.min(j0 + 1, N - 1);
    const ti = fi - i0, tj = fj - j0;
    const a = heights[j0 * N + i0], b = heights[j0 * N + i1];
    const c = heights[j1 * N + i0], d = heights[j1 * N + i1];
    return lerp(lerp(a, b, ti), lerp(c, d, ti), tj);
  };
}

function buildSite(place, hf, canvas, latSpan, lonSpan) {
  clearSite();
  siteRoot = new T.Group();
  scene.add(siteRoot);

  const size = place.size;
  const heightAt = hf.sample;
  const minH = hf.minH, maxH = hf.maxH;

  terrain = {
    place, size, latSpan, lonSpan, heightAt, minH, maxH, source: hf.source,
    slopeAt(x, z) {
      const d = Math.max(2, size / 500);
      const sx = (heightAt(x + d, z) - heightAt(x - d, z)) / (2 * d);
      const sz = (heightAt(x, z + d) - heightAt(x, z - d)) / (2 * d);
      return Math.hypot(sx, sz);
    }
  };

  // 贴地卫星影像
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;

  const RES = 160;
  const geo = new T.PlaneGeometry(size, size, RES, RES);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();

  const mat = new T.MeshStandardMaterial({ map: tex, roughness: 0.97, metalness: 0 });
  const mesh = new T.Mesh(geo, mat);
  mesh.receiveShadow = true;
  siteRoot.add(mesh);
  terrain.mesh = mesh;

  // 海平面（只有低于海平面时才会看见）
  if (minH < 0.5) {
    const wg = new T.PlaneGeometry(size * 2.4, size * 2.4);
    wg.rotateX(-Math.PI / 2);
    const wm = new T.MeshStandardMaterial({
      color: 0x2a6a9c, transparent: true, opacity: 0.72, roughness: 0.15, metalness: 0.2
    });
    const water = new T.Mesh(wg, wm);
    water.position.y = 0;
    siteRoot.add(water);
    terrain.water = water;
  }

  // 阴影范围
  const pad = size * 0.72;
  const sc = sun.shadow.camera;
  sc.left = -pad; sc.right = pad; sc.top = pad; sc.bottom = -pad;
  sc.near = 1; sc.far = size * 4.5;
  sc.updateProjectionMatrix();

  updateSun(state.hour);

  // 出生点：坡度小、离中心近（先定出生点，撒植被时避开它）
  const rng = mulberry32(hashStr(place.id) ^ 0x1234abcd);
  let best = { x: 0, z: 0, score: 1e9 };
  for (let k = 0; k < 300; k++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * size * 0.1;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const h = heightAt(x, z);
    if (h < 1) continue;
    const s = terrain.slopeAt(x, z);
    const score = s * 10 + (rad / size) * 5;
    if (score < best.score) best = { x, z, score };
  }
  state.spawn = { x: best.x, z: best.z };

  buildVegetation();
  buildAnimals();
  resetView();
  mpOnPlaceChange(place.id);

  markOnMap(place.lat, place.lon);
  updatePlaceChips();
  updateStat();
}

function clearSite() {
  if (!siteRoot) return;
  scene.remove(siteRoot);
  disposeObj(siteRoot);
  siteRoot = null;
  terrain = null;
  vegGroup = null;
  animalGroup = null;
  animals = [];
}

function resetView() {
  if (!terrain) return;
  state.mode = 'walk';
  state.run = false;
  const sp = state.spawn;
  camera.position.set(sp.x, terrain.heightAt(sp.x, sp.z) + EYE, sp.z);
  state.pitch = 0.02;
  state.yaw = Math.atan2(sp.x, sp.z);   // 面向地块中心
  el('btnFly').classList.remove('on');
  el('btnRun').classList.remove('on');
  el('btnUp').classList.add('hidden');
  el('btnDown').classList.add('hidden');
  updateSun(state.hour);
}

/* ------------------------------------------------------------------ *
 *  植被：程序化几何 + InstancedMesh（每棵树都不一样）
 * ------------------------------------------------------------------ */
const PLANT_BUILDERS = {
  broadleaf() {
    const trunk = mergeGeoms([{ geo: new T.CylinderGeometry(0.3, 0.55, 7, 6), m: mat4(0, 3.5, 0) }]);
    const leaf = mergeGeoms([
      { geo: new T.IcosahedronGeometry(3.5, 1), m: mat4(0, 8.6, 0) },
      { geo: new T.IcosahedronGeometry(2.5, 0), m: mat4(2.1, 7.2, 0.9) },
      { geo: new T.IcosahedronGeometry(2.7, 0), m: mat4(-1.9, 7.6, -1.1) }
    ]);
    return { trunk, leaf };
  },
  emergent() {
    const trunk = mergeGeoms([{ geo: new T.CylinderGeometry(0.6, 1.0, 22, 7), m: mat4(0, 11, 0) }]);
    const leaf = mergeGeoms([
      { geo: new T.IcosahedronGeometry(6.5, 1), m: mat4(0, 25, 0) },
      { geo: new T.IcosahedronGeometry(4.5, 0), m: mat4(5.0, 22.5, 1.5) },
      { geo: new T.IcosahedronGeometry(4.8, 0), m: mat4(-4.2, 23.5, -2.2) }
    ]);
    return { trunk, leaf };
  },
  conifer() {
    const trunk = mergeGeoms([{ geo: new T.CylinderGeometry(0.18, 0.32, 3.5, 6), m: mat4(0, 1.75, 0) }]);
    const leaf = mergeGeoms([
      { geo: new T.ConeGeometry(2.7, 5.5, 7), m: mat4(0, 4.6, 0) },
      { geo: new T.ConeGeometry(2.1, 4.6, 7), m: mat4(0, 7.9, 0) },
      { geo: new T.ConeGeometry(1.4, 4.0, 7), m: mat4(0, 11.0, 0) }
    ]);
    return { trunk, leaf };
  },
  pine() {
    const trunk = mergeGeoms([{ geo: new T.CylinderGeometry(0.28, 0.5, 7.5, 6), m: mat4(0, 3.75, 0) }]);
    const leaf = mergeGeoms([
      { geo: new T.IcosahedronGeometry(3.4, 1), m: mat4(0, 8.4, 0, 0, 0, 0, 1, 0.42, 1) },
      { geo: new T.IcosahedronGeometry(2.6, 1), m: mat4(2.4, 7.3, 0.4, 0, 0, 0, 1, 0.42, 1) },
      { geo: new T.IcosahedronGeometry(2.4, 1), m: mat4(-2.0, 7.1, -0.6, 0, 0, 0, 1, 0.42, 1) }
    ]);
    return { trunk, leaf };
  },
  palm() {
    const trunk = mergeGeoms([{ geo: new T.CylinderGeometry(0.22, 0.36, 8, 6), m: mat4(0, 4, 0) }]);
    const parts = [];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const g = new T.ConeGeometry(0.55, 3.6, 4);
      g.translate(0, 1.8, 0);
      parts.push({ geo: g, m: mat4(Math.sin(a) * 0.9, 8.0, Math.cos(a) * 0.9, 1.25, a, 0, 1, 1, 1, 'YXZ') });
    }
    return { trunk, leaf: mergeGeoms(parts) };
  },
  cactus() {
    const parts = [
      { geo: new T.CylinderGeometry(0.5, 0.55, 4, 8), m: mat4(0, 2, 0) },
      { geo: new T.CylinderGeometry(0.26, 0.28, 1.5, 6), m: mat4(0.85, 2.4, 0, 0, 0, -0.9) },
      { geo: new T.CylinderGeometry(0.26, 0.28, 1.5, 6), m: mat4(-0.85, 2.9, 0, 0, 0, 0.9) }
    ];
    return { trunk: null, leaf: mergeGeoms(parts) };
  },
  shrub() {
    const leaf = mergeGeoms([
      { geo: new T.IcosahedronGeometry(0.95, 0), m: mat4(0, 0.7, 0) },
      { geo: new T.IcosahedronGeometry(0.7, 0), m: mat4(0.8, 0.55, 0.2) },
      { geo: new T.IcosahedronGeometry(0.65, 0), m: mat4(-0.6, 0.5, -0.5) }
    ]);
    return { trunk: null, leaf };
  },
  rock() {
    const leaf = mergeGeoms([
      { geo: new T.DodecahedronGeometry(1, 0), m: mat4(0, 0.55, 0, 0.3, 0.6, 0, 1.1, 0.75, 0.95) },
      { geo: new T.DodecahedronGeometry(0.6, 0), m: mat4(0.9, 0.3, 0.4, 0.1, 1.4, 0.2, 1, 0.7, 1) }
    ]);
    return { trunk: null, leaf };
  }
};

function buildVegetation() {
  if (vegGroup) { siteRoot.remove(vegGroup); disposeObj(vegGroup); vegGroup = null; }
  vegGroup = new T.Group();
  const place = terrain.place;
  const rng = mulberry32(hashStr(place.id) ^ 0x5bd1e995);
  const q = { low: 0.4, mid: 0.7, high: 1.0 }[state.quality] || 0.7;

  for (const sp of place.flora) {
    addPlantSpecies(vegGroup, sp, Math.max(1, Math.round((sp.count || 20) * q)), rng);
  }
  // 石头
  addPlantSpecies(vegGroup, {
    name: '岩石', emoji: '🪨', kind: 'rock', color: '#8b8a85',
    minScale: 0.35, maxScale: 1.5, maxSlope: 1.2,
    facts: ['这些岩石是程序化撒上去的，每块的形状和朝向都不同。']
  }, Math.round(260 * q), rng);

  siteRoot.add(vegGroup);
}

function addPlantSpecies(group, sp, n, rng) {
  const builder = PLANT_BUILDERS[sp.kind] || PLANT_BUILDERS.broadleaf;
  const parts = builder();

  const leafMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, flatShading: true });
  const trunkMat = new T.MeshStandardMaterial({ color: 0x5c4632, roughness: 1 });

  const leafMesh = new T.InstancedMesh(parts.leaf, leafMat, n);
  leafMesh.castShadow = true;
  leafMesh.receiveShadow = true;
  leafMesh.frustumCulled = false;
  leafMesh.userData.species = sp;

  let trunkMesh = null;
  if (parts.trunk) {
    trunkMesh = new T.InstancedMesh(parts.trunk, trunkMat, n);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    trunkMesh.frustumCulled = false;
    trunkMesh.userData.species = sp;
  }

  const dummy = new T.Object3D();
  const baseCol = new T.Color(sp.color || '#4f7a3a');
  const minS = sp.minScale || 0.8, maxS = sp.maxScale || 1.3;
  const maxSlope = sp.maxSlope === undefined ? 0.85 : sp.maxSlope;
  const limit = terrain.size * 0.47;
  let placed = 0, tries = 0;

  while (placed < n && tries < n * 16) {
    tries++;
    const ang = rng() * Math.PI * 2;
    const rad = limit * Math.pow(rng(), 2);   // 越靠近中心越密
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    if (Math.hypot(x - state.spawn.x, z - state.spawn.z) < 7) continue;   // 出生点留空
    const h = terrain.heightAt(x, z);
    if (h < 1.0) continue;
    if (terrain.slopeAt(x, z) > maxSlope) continue;

    const s = lerp(minS, maxS, rng());
    dummy.position.set(x, h - 0.15, z);
    dummy.rotation.set((rng() - 0.5) * 0.1, rng() * Math.PI * 2, (rng() - 0.5) * 0.1);
    dummy.scale.set(s * (0.85 + rng() * 0.3), s * (0.85 + rng() * 0.3), s * (0.85 + rng() * 0.3));
    dummy.updateMatrix();

    leafMesh.setMatrixAt(placed, dummy.matrix);
    if (trunkMesh) trunkMesh.setMatrixAt(placed, dummy.matrix);
    // 每一株的颜色都有一点差别
    const c = baseCol.clone().offsetHSL((rng() - 0.5) * 0.04, (rng() - 0.5) * 0.18, (rng() - 0.5) * 0.1);
    leafMesh.setColorAt(placed, c);
    placed++;
  }

  leafMesh.count = placed;
  leafMesh.instanceMatrix.needsUpdate = true;
  if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
  if (placed > 0) group.add(leafMesh); else leafMesh.geometry.dispose();

  if (trunkMesh) {
    trunkMesh.count = placed;
    trunkMesh.instanceMatrix.needsUpdate = true;
    if (placed > 0) group.add(trunkMesh); else trunkMesh.geometry.dispose();
  }
}

/* ------------------------------------------------------------------ *
 *  动物：低模 + 程序化步态（每只都有自己的参数）
 * ------------------------------------------------------------------ */
function makeAnimal(spec, rng) {
  const L = spec.size || 1.5;
  const col = new T.Color(spec.color || '#9a7a58');
  col.offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.15, (rng() - 0.5) * 0.08);
  const mat = new T.MeshStandardMaterial({ color: col, roughness: 0.95, metalness: 0, flatShading: true });
  const matDark = new T.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.55), roughness: 1, flatShading: true });

  const g = new T.Group();
  const legs = [];
  let wings = null;

  if (spec.kind === 'bird') {
    const body = new T.Mesh(new T.IcosahedronGeometry(L * 0.34, 1), mat);
    body.scale.set(0.85, 0.85, 1.2);
    body.position.y = L * 0.62;
    body.castShadow = true;
    g.add(body);

    const head = new T.Mesh(new T.IcosahedronGeometry(L * 0.2, 1), mat);
    head.position.set(0, L * 0.98, L * 0.3);
    head.castShadow = true;
    g.add(head);

    const beak = new T.Mesh(new T.ConeGeometry(L * 0.08, L * 0.32, 5), matDark);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, L * 0.95, L * 0.52);
    g.add(beak);

    const tail = new T.Mesh(new T.BoxGeometry(L * 0.2, L * 0.04, L * 0.45), matDark);
    tail.position.set(0, L * 0.62, -L * 0.55);
    g.add(tail);

    wings = [];
    for (const s of [-1, 1]) {
      const wg = new T.BoxGeometry(L * 0.55, L * 0.05, L * 0.34);
      wg.translate(s * L * 0.27, 0, 0);
      const w = new T.Mesh(wg, matDark);
      w.position.set(s * L * 0.12, L * 0.68, 0);
      g.add(w);
      wings.push({ mesh: w, side: s });
    }

    const legGeo = new T.BoxGeometry(L * 0.05, L * 0.3, L * 0.05);
    legGeo.translate(0, -L * 0.15, 0);
    for (const s of [-1, 1]) {
      const leg = new T.Mesh(legGeo, matDark);
      leg.position.set(s * L * 0.12, L * 0.3, 0);
      g.add(leg);
      legs.push({ mesh: leg, phase: s > 0 ? Math.PI : 0 });
    }
  } else {
    // 四足
    const legLen = L * 0.45, bodyH = L * 0.45, bodyW = L * 0.45, bodyL = L;
    const bodyY = legLen + bodyH / 2 + L * 0.02;

    const body = new T.Mesh(new T.BoxGeometry(bodyW, bodyH, bodyL), mat);
    body.position.y = bodyY;
    body.castShadow = true;
    g.add(body);

    if (spec.hump) {
      const hump = new T.Mesh(new T.SphereGeometry(L * 0.26, 8, 6), mat);
      hump.scale.set(0.8, 0.7, 1.1);
      hump.position.set(0, bodyY + bodyH * 0.42, -L * 0.05);
      hump.castShadow = true;
      g.add(hump);
    }

    // 脖子 / 头
    let headY = bodyY + bodyH * 0.5;
    let headZ = bodyL * 0.55;
    if (spec.neck) {
      const neck = new T.Mesh(new T.BoxGeometry(L * 0.16, L * 0.55, L * 0.16), mat);
      neck.position.set(0, headY + L * 0.2, bodyL * 0.42);
      neck.castShadow = true;
      g.add(neck);
      headY += L * 0.42;
      headZ = bodyL * 0.55;
    }
    const head = new T.Mesh(new T.BoxGeometry(L * 0.3, L * 0.28, L * 0.36), mat);
    head.position.set(0, headY + L * 0.05, headZ);
    head.castShadow = true;
    g.add(head);

    if (spec.ears) {
      for (const s of [-1, 1]) {
        const ear = new T.Mesh(new T.ConeGeometry(L * 0.07, L * 0.2, 4), matDark);
        ear.position.set(s * L * 0.1, headY + L * 0.22, headZ);
        g.add(ear);
      }
    }

    const tail = new T.Mesh(new T.BoxGeometry(L * 0.06, L * 0.06, L * 0.42), matDark);
    tail.position.set(0, bodyY + bodyH * 0.25, -bodyL * 0.55);
    g.add(tail);

    const legGeo = new T.BoxGeometry(L * 0.12, legLen, L * 0.12);
    legGeo.translate(0, -legLen / 2, 0);
    const spots = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = spots[i];
      const leg = new T.Mesh(legGeo, matDark);
      leg.position.set(sx * bodyW * 0.4, legLen + L * 0.02, sz * bodyL * 0.33);
      leg.castShadow = true;
      g.add(leg);
      // 对角步态
      legs.push({ mesh: leg, phase: (i === 0 || i === 3) ? 0 : Math.PI });
    }
  }

  // 每只动物自己的参数
  const a = {
    group: g, legs, wings, L,
    species: spec,
    pos: new T.Vector3(),
    target: { x: 0, z: 0 },
    speed: (0.9 + rng() * 1.5) * Math.min(1.7, Math.max(0.5, L / 1.3)),
    speedNow: 0,
    gaitRate: 3.5 + rng() * 3.5,
    gaitAmp: 0.32 + rng() * 0.38,
    gaitPhase: rng() * Math.PI * 2,
    gaitT: 0,
    wait: rng() * 4,
    turn: 2.0 + rng() * 2.2,
    seed: Math.floor(rng() * 46656).toString(36),
    row: 0
  };
  return a;
}

function buildAnimals() {
  animals = [];
  animalGroup = new T.Group();
  const rng = mulberry32(hashStr(terrain.place.id + ':fauna'));
  const limit = terrain.size * 0.3;

  for (const sp of terrain.place.fauna) {
    const n = sp.count || 2;
    for (let i = 0; i < n; i++) {
      const a = makeAnimal(sp, rng);
      let x = 0, z = 0, tries = 0;
      do {
        const ang = rng() * Math.PI * 2;
        const rad = rng() * limit;   // 越靠近中心越密
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
        tries++;
      } while (tries < 25 && (terrain.heightAt(x, z) < 1 || terrain.slopeAt(x, z) > 1.1));

      a.pos.set(x, 0, z);
      a.target.x = x; a.target.z = z;
      a.group.position.set(x, terrain.heightAt(x, z), z);
      a.group.rotation.y = rng() * Math.PI * 2;
      animalGroup.add(a.group);
      animals.push(a);
    }
  }
  siteRoot.add(animalGroup);
}

function pickAnimalTarget(a) {
  for (let k = 0; k < 14; k++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * 45;
    const x = a.pos.x + Math.cos(ang) * r;
    const z = a.pos.z + Math.sin(ang) * r;
    if (Math.abs(x) > terrain.size * 0.45 || Math.abs(z) > terrain.size * 0.45) continue;
    if (terrain.heightAt(x, z) < 1) continue;
    if (terrain.slopeAt(x, z) > 1.2) continue;
    a.target.x = x; a.target.z = z;
    return;
  }
  a.target.x = a.pos.x; a.target.z = a.pos.z;
}

function updateAnimals(dt, time) {
  if (!terrain) return;
  for (const a of animals) {
    if (a.wait > 0) {
      a.wait -= dt;
      a.speedNow = Math.max(0, a.speedNow - dt * 5);
    } else {
      const dx = a.target.x - a.pos.x, dz = a.target.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.0) {
        pickAnimalTarget(a);
        a.wait = 1.2 + Math.random() * 4;
      } else {
        a.speedNow = lerp(a.speedNow, a.speed, Math.min(1, dt * 2));
        a.pos.x += (dx / d) * a.speedNow * dt;
        a.pos.z += (dz / d) * a.speedNow * dt;
        const want = Math.atan2(dx, dz);
        let diff = want - a.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.group.rotation.y += clamp(diff, -a.turn * dt, a.turn * dt);
      }
    }

    const gy = terrain.heightAt(a.pos.x, a.pos.z);
    a.group.position.set(a.pos.x, gy, a.pos.z);

    const moveRatio = a.speed > 0 ? clamp(a.speedNow / a.speed, 0, 1) : 0;
    a.gaitT += dt * a.gaitRate * (0.25 + moveRatio);
    const amp = a.gaitAmp * moveRatio;
    for (const lg of a.legs) lg.mesh.rotation.x = Math.sin(a.gaitT + lg.phase) * amp;
    if (a.wings) {
      const fl = Math.sin(time * 10 + a.gaitPhase) * 0.45 * (0.3 + moveRatio);
      for (const w of a.wings) w.mesh.rotation.z = w.side * (0.15 + fl);
    }
    if (moveRatio > 0.05) a.group.position.y += Math.abs(Math.sin(a.gaitT)) * 0.025 * a.L * moveRatio;
  }
}

/* ------------------------------------------------------------------ *
 *  输入 / 移动
 * ------------------------------------------------------------------ */
function updateControls(dt) {
  if (!terrain) return;

  let ix = 0, iy = 0;
  if (keys['KeyW'] || keys['ArrowUp']) iy += 1;
  if (keys['KeyS'] || keys['ArrowDown']) iy -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) ix += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
  ix += joy.x; iy += joy.y;
  const len = Math.hypot(ix, iy);
  if (len > 1) { ix /= len; iy /= len; }

  const yaw = state.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const speed = state.mode === 'fly' ? (state.run ? 130 : 45) : (state.run ? 9 : 4.0);

  camera.position.x += (fx * iy + rx * ix) * speed * dt;
  camera.position.z += (fz * iy + rz * ix) * speed * dt;

  const lim = terrain.size * 0.49;
  camera.position.x = clamp(camera.position.x, -lim, lim);
  camera.position.z = clamp(camera.position.z, -lim, lim);

  if (state.mode === 'fly') {
    let vy = 0;
    if (keys['KeyE'] || state.flyUp) vy += 1;
    if (keys['KeyQ'] || state.flyDown) vy -= 1;
    camera.position.y += vy * speed * dt;
    camera.position.y = Math.max(camera.position.y,
      terrain.heightAt(camera.position.x, camera.position.z) + 1.5);
  } else {
    camera.position.y = terrain.heightAt(camera.position.x, camera.position.z) + EYE;
  }

  camera.rotation.set(state.pitch, state.yaw, 0);
}

function bindInput() {
  const dom = renderer.domElement;
  dom.style.touchAction = 'none';

  // 拖动看四周 / 轻点选中
  let lookPtr = null, lookX = 0, lookY = 0, moved = 0, downT = 0;
  dom.addEventListener('pointerdown', (e) => {
    if (lookPtr !== null) return;
    lookPtr = e.pointerId;
    lookX = e.clientX; lookY = e.clientY;
    moved = 0; downT = performance.now();
    try { dom.setPointerCapture(e.pointerId); } catch (err) {}
  });
  dom.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookPtr) return;
    const dx = e.clientX - lookX, dy = e.clientY - lookY;
    lookX = e.clientX; lookY = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    state.yaw -= dx * 0.0032;
    state.pitch = clamp(state.pitch - dy * 0.0032, -1.35, 1.35);
  });
  const endLook = (e) => {
    if (e.pointerId !== lookPtr) return;
    lookPtr = null;
    if (moved < 10 && performance.now() - downT < 450) onTap(e.clientX, e.clientY);
  };
  dom.addEventListener('pointerup', endLook);
  dom.addEventListener('pointercancel', (e) => { if (e.pointerId === lookPtr) lookPtr = null; });

  // 摇杆
  const joyEl = el('joy'), knob = el('knob');
  let joyId = null;
  const setJoy = (e) => {
    const r = joyEl.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const max = r.width * 0.34;
    const d = Math.hypot(dx, dy);
    if (d > max) { dx = dx / d * max; dy = dy / d * max; }
    knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    joy.x = dx / max;
    joy.y = -dy / max;
  };
  joyEl.addEventListener('pointerdown', (e) => {
    joyId = e.pointerId;
    try { joyEl.setPointerCapture(e.pointerId); } catch (err) {}
    setJoy(e);
  });
  joyEl.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) setJoy(e); });
  const endJoy = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null; joy.x = 0; joy.y = 0;
    knob.style.transform = 'translate(0,0)';
  };
  joyEl.addEventListener('pointerup', endJoy);
  joyEl.addEventListener('pointercancel', endJoy);

  // 按住上/下
  const holdBtn = (id, on, off) => {
    const b = el(id);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); on(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => b.addEventListener(t, off));
  };
  holdBtn('btnUp', () => { state.flyUp = true; }, () => { state.flyUp = false; });
  holdBtn('btnDown', () => { state.flyDown = true; }, () => { state.flyDown = false; });

  // 键盘
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code === 'KeyF') toggleFly();
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setRun(true);
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setRun(false);
  });
}

/* ------------------------------------------------------------------ *
 *  点选 / 知识卡
 * ------------------------------------------------------------------ */
function onTap(px, py) {
  if (!terrain) return;

  // 1) 先找动物：屏幕空间里最近的
  const v = _vec;
  let best = null, bestD = Math.max(52, Math.min(window.innerWidth, window.innerHeight) * 0.1);
  for (const a of animals) {
    v.set(a.pos.x, a.group.position.y + a.L * 0.9, a.pos.z).project(camera);
    if (v.z > 1) continue;
    const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
    const d = Math.hypot(sx - px, sy - py);
    if (d < bestD) { bestD = d; best = a; }
  }
  if (best) { showAnimalCard(best); return; }

  // 2) 射线：植物 → 地形
  const ndc = new T.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  raycaster.far = 1200;
  const inst = [];
  if (vegGroup) vegGroup.traverse((o) => { if (o.isInstancedMesh) inst.push(o); });
  const hits = raycaster.intersectObjects(inst, false);
  if (hits.length) {
    const sp = hits[0].object.userData.species;
    if (sp) { showPlantCard(sp, hits[0].instanceId); return; }
  }
  const th = raycaster.intersectObject(terrain.mesh, false);
  if (th.length) showTerrainCard(th[0].point);
}

function showCard(emoji, title, sub, bodyHtml) {
  el('cardEmoji').textContent = emoji;
  el('cardTitle').textContent = title;
  el('cardSub').textContent = sub;
  el('cardBody').innerHTML = bodyHtml;
  el('card').classList.remove('hidden');
}
function closeCard() { el('card').classList.add('hidden'); }

function factsHtml(facts) {
  if (!facts || !facts.length) return '';
  return '<ul>' + facts.map((f) => '<li>' + f + '</li>').join('') + '</ul>';
}

function showPlantCard(sp, instanceId) {
  showCard(sp.emoji || '🌿', sp.name, (sp.latin || '程序化生成的植株') + ' · 种子 #' + ((instanceId + 1) * 2654435761 % 0xffff).toString(16),
    factsHtml(sp.facts) + '<span class="tag">这株的大小、朝向、颜色都由随机种子单独决定</span>');
}

function showAnimalCard(a) {
  const sp = a.species;
  showCard(sp.emoji || '🐾', sp.name, (sp.latin || '') + ' · 个体 #' + a.seed,
    factsHtml(sp.facts) +
    '<span class="tag">步速 ' + a.speed.toFixed(1) + ' m/s · 步频 ' + a.gaitRate.toFixed(1) + ' · 摆幅 ' + a.gaitAmp.toFixed(2) + '</span>');
}

function showTerrainCard(point) {
  const t = terrain;
  const lat = t.place.lat - (point.z / 111320);
  const lon = t.place.lon + (point.x / (111320 * Math.cos(t.place.lat * DEG)));
  const alt = Math.round(point.y);
  const p = t.place;
  const facts = p.facts && p.facts.length ? p.facts : ['这里的地形来自真实高程数据，影像来自真实卫星照片。'];
  const one = facts[Math.floor(Math.abs(point.x * 7 + point.z * 13)) % facts.length];
  showCard('📍', p.name + ' · 地面', '纬度 ' + lat.toFixed(5) + '° · 经度 ' + lon.toFixed(5) + '° · 海拔 ' + alt + ' m',
    '<p>' + one + '</p>' + (p.biomeNote ? '<span class="tag">' + p.biomeNote + '</span>' : ''));
}

/* ------------------------------------------------------------------ *
 *  界面
 * ------------------------------------------------------------------ */
function setRun(on) {
  state.run = !!on;
  el('btnRun').classList.toggle('on', !!on);
}
function toggleFly() {
  state.mode = state.mode === 'fly' ? 'walk' : 'fly';
  const flying = state.mode === 'fly';
  el('btnFly').classList.toggle('on', flying);
  el('btnUp').classList.toggle('hidden', !flying);
  el('btnDown').classList.toggle('hidden', !flying);
  if (!flying && terrain) camera.position.y = terrain.heightAt(camera.position.x, camera.position.z) + EYE;
}

function updateStat() {
  if (!terrain) return;
  const p = camera.position;
  const lat = terrain.place.lat - p.z / 111320;
  const lon = terrain.place.lon + p.x / (111320 * Math.cos(terrain.place.lat * DEG));
  el('statText').textContent =
    lat.toFixed(4) + '°, ' + lon.toFixed(4) + '° · 海拔 ' + Math.round(p.y) + ' m · ' + (state.mode === 'fly' ? '飞行' : '步行');
}

function updatePlaceChips() {
  const box = el('placeChips');
  box.innerHTML = '';
  for (const p of PLACES) {
    const b = document.createElement('button');
    b.className = 'chip' + (state.place && state.place.id === p.id ? ' on' : '');
    b.textContent = p.emoji + ' ' + p.name;
    b.addEventListener('click', () => {
      el('panel').classList.add('hidden');
      loadPlace(p);
    });
    box.appendChild(b);
  }
  const cur = state.place;
  if (cur && cur.id.indexOf('custom') === 0) {
    const b = document.createElement('button');
    b.className = 'chip on';
    b.textContent = '📍 自定义位置';
    box.appendChild(b);
  }
}

// 世界地图
let mapCanvas = null;
let mapMarker = null;
let mapLoading = false;

async function initWorldMap() {
  if (mapLoading) return;
  mapLoading = true;
  const cv = el('worldMap');
  const w = 1024, h = 512;
  mapCanvas = document.createElement('canvas');
  mapCanvas.width = w; mapCanvas.height = h;
  const ctx = mapCanvas.getContext('2d');
  ctx.fillStyle = '#0b2030';
  ctx.fillRect(0, 0, w, h);
  const jobs = [];
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 4; tx++) jobs.push({ tx, ty });
  let idx = 0;
  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= jobs.length) return;
      const j = jobs[i];
      try {
        const img = await loadImage(TILE_URL + '2/' + j.ty + '/' + j.tx);
        ctx.drawImage(img, j.tx * 256, j.ty * 256, 256, 256);
      } catch (e) {}
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  drawWorldMap();
}

function drawWorldMap() {
  const cv = el('worldMap');
  const ctx = cv.getContext('2d');
  if (mapCanvas) ctx.drawImage(mapCanvas, 0, 0, cv.width, cv.height);
  if (mapMarker) {
    const x = (mapMarker.lon + 180) / 360 * cv.width;
    const yf = (1 - Math.log(Math.tan(Math.PI / 4 + mapMarker.lat * DEG / 2)) / Math.PI) / 2;
    const y = yf * cv.height;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff5d4d';
    ctx.fill();
  }
}

function markOnMap(lat, lon) {
  mapMarker = { lat, lon };
  drawWorldMap();
}

function bindUI() {
  el('cardClose').addEventListener('click', closeCard);
  el('btnMenu').addEventListener('click', () => {
    el('panel').classList.remove('hidden');
    initWorldMap().then(drawWorldMap);
  });
  el('panelClose').addEventListener('click', () => el('panel').classList.add('hidden'));
  el('panel').addEventListener('click', (e) => { if (e.target === el('panel')) el('panel').classList.add('hidden'); });

  el('btnFly').addEventListener('click', toggleFly);
  el('btnRun').addEventListener('click', () => setRun(!state.run));
  el('resetBtn').addEventListener('click', () => { resetView(); el('panel').classList.add('hidden'); });

  el('hourRange').addEventListener('input', (e) => {
    state.hour = parseFloat(e.target.value);
    updateSun(state.hour);
  });

  // 画质
  el('qualityRow').addEventListener('click', (e) => {
    const q = e.target && e.target.dataset ? e.target.dataset.q : null;
    if (q) setQuality(q);
  });
  updateQualityButtons();

  // 世界地图点选
  const cv = el('worldMap');
  cv.addEventListener('click', (e) => {
    const r = cv.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = (e.clientY - r.top) / r.height;
    const lon = u * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / DEG;
    el('latIn').value = lat.toFixed(4);
    el('lonIn').value = lon.toFixed(4);
    mapMarker = { lat, lon };
    drawWorldMap();
  });

  el('goBtn').addEventListener('click', () => {
    const lat = parseFloat(el('latIn').value);
    const lon = parseFloat(el('lonIn').value);
    if (!isFinite(lat) || !isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
      el('latIn').style.borderColor = '#ff7a66';
      return;
    }
    el('panel').classList.add('hidden');
    loadPlace(makeCustomPlace(lat, lon));
  });

  el('retryBtn').addEventListener('click', () => {
    if (state.place) loadPlace(state.place);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') { el('panel').classList.add('hidden'); closeCard(); }
  });
}

function makeCustomPlace(lat, lon) {
  return {
    id: 'custom_' + lat.toFixed(3) + '_' + lon.toFixed(3),
    name: '自定义 · ' + lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°',
    emoji: '📍', lat, lon, size: 2200, hour: state.hour, autoBiome: true,
    blurb: '你在地图上选的位置。',
    facts: ['这个位置的地形来自 Open-Meteo 的高程数据，影像是 Esri 的真实卫星照片。'],
    flora: [], fauna: []
  };
}

function updateQualityButtons() {
  const btns = el('qualityRow').querySelectorAll('button');
  btns.forEach((b) => b.classList.toggle('on', b.dataset.q === state.quality));
}

function setQuality(q) {
  state.quality = q;
  updateQualityButtons();
  renderer.setPixelRatio(q === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  const sm = q === 'low' ? 1024 : q === 'high' ? 2048 : 1536;
  sun.shadow.mapSize.set(sm, sm);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.castShadow = q !== 'low';
  if (terrain) buildVegetation();
}


/* ------------------------------------------------------------------ *
 *  多人：公共 MQTT 中继（免注册）+ 位置同步 + 聊天
 * ------------------------------------------------------------------ */
const MP = {
  client: null, connected: false,
  id: Math.random().toString(36).slice(2, 10),
  name: '', color: '#7ab8ff', topic: '',
  players: new Map(), lastSend: 0
};
let remoteGroup = null;

function escapeHtml(x) {
  return String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function initMultiplayer() {
  if (typeof window.mqtt === 'undefined') { console.warn('mqtt 没加载'); return; }
  MP.color = '#' + new T.Color().setHSL(Math.random(), 0.55, 0.58).getHexString();

  let saved = null;
  try { saved = localStorage.getItem('eo_name'); } catch (e) {}
  if (saved) {
    MP.name = saved;
    el('join').classList.add('hidden');
    mpConnect();
  } else {
    el('join').classList.remove('hidden');
    el('joinName').value = '旅人' + Math.floor(100 + Math.random() * 900);
  }

  el('joinBtn').addEventListener('click', () => {
    const n = (el('joinName').value || '').trim().slice(0, 12);
    if (!n) return;
    MP.name = n;
    try { localStorage.setItem('eo_name', n); } catch (e) {}
    el('join').classList.add('hidden');
    mpConnect();
  });
  el('joinName').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('joinBtn').click(); });

  el('btnChat').addEventListener('click', () => {
    const bar = el('chatbar');
    bar.classList.toggle('hidden');
    if (!bar.classList.contains('hidden')) { try { el('chatInput').focus(); } catch (e) {} }
  });
  const sendChat = () => {
    const t = (el('chatInput').value || '').trim();
    if (!t) return;
    el('chatInput').value = '';
    mpSendChat(t);
  };
  el('chatSend').addEventListener('click', sendChat);
  el('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

  window.addEventListener('pagehide', () => {
    try {
      if (MP.client && MP.connected && MP.topic) MP.client.publish(MP.topic, JSON.stringify({ t: 'l', id: MP.id }));
    } catch (e) {}
  });
}

function mpConnect() {
  if (MP.client) return;
  if (state.place) MP.topic = 'earthonline/v1/' + state.place.id;
  const client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
    clientId: 'eo_' + MP.id + Math.random().toString(16).slice(2, 5),
    clean: true, keepalive: 30, reconnectPeriod: 3000, connectTimeout: 8000
  });
  MP.client = client;
  client.on('connect', () => {
    MP.connected = true;
    if (MP.topic) client.subscribe(MP.topic);
    client.publish(MP.topic, JSON.stringify({ t: 'j', id: MP.id, n: MP.name, c: MP.color }));
    mpSendNow();
    updatePlayersPill();
    addChatLine('系统', '已连上多人中继 · 2 秒内会看到同一地点的人', '#9fb6d6', true);
  });
  client.on('close', () => { MP.connected = false; updatePlayersPill(); });
  client.on('error', (e) => { console.warn('mqtt error', e && e.message); });
  client.on('message', (topic, payload) => {
    if (topic !== MP.topic) return;
    let m = null;
    try { m = JSON.parse(payload.toString()); } catch (e) { return; }
    mpOnMessage(m);
  });
}

function mpOnPlaceChange(placeId) {
  clearRemotes();
  if (MP.client && MP.connected && MP.topic) {
    try { MP.client.unsubscribe(MP.topic); } catch (e) {}
  }
  MP.topic = 'earthonline/v1/' + placeId;
  if (MP.client && MP.connected) {
    MP.client.subscribe(MP.topic);
    MP.client.publish(MP.topic, JSON.stringify({ t: 'j', id: MP.id, n: MP.name, c: MP.color }));
    mpSendNow();
  }
  updatePlayersPill();
}

function mpSendNow() {
  if (!MP.client || !MP.connected || !MP.topic) return;
  const p = camera.position;
  MP.client.publish(MP.topic, JSON.stringify({
    t: 'p', id: MP.id, n: MP.name, c: MP.color,
    x: +p.x.toFixed(1), z: +p.z.toFixed(1), y: +p.y.toFixed(1),
    yaw: +state.yaw.toFixed(2), m: state.mode
  }), { qos: 0 });
  MP.lastSend = performance.now();
}

function mpTick(now) {
  if (!MP.connected) return;
  if (now - MP.lastSend < 180) return;
  mpSendNow();
}

function mpOnMessage(m) {
  if (!m || m.id === MP.id) return;
  if (m.t === 'p') {
    let rp = MP.players.get(m.id);
    if (!rp) { rp = createRemotePlayer(m); MP.players.set(m.id, rp); updatePlayersPill(); }
    rp.tx = m.x; rp.tz = m.z; rp.ty = m.y; rp.tyaw = m.yaw; rp.mode = m.m || 'walk';
    rp.last = performance.now();
  } else if (m.t === 'c') {
    addChatLine(m.n || '玩家', m.text, m.c, false);
  } else if (m.t === 'l') {
    removeRemote(m.id);
  } else if (m.t === 'j') {
    if (MP.topic) mpSendNow();
  }
}

function makeAvatar(hex) {
  const col = new T.Color(hex);
  const matBody = new T.MeshStandardMaterial({ color: col, roughness: 0.85, flatShading: true });
  const matSkin = new T.MeshStandardMaterial({ color: 0xe8b48f, roughness: 0.9, flatShading: true });
  const matDark = new T.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.55), roughness: 0.9, flatShading: true });
  const g = new T.Group();

  const body = new T.Mesh(new T.BoxGeometry(0.42, 0.62, 0.24), matBody);
  body.position.y = 1.06; body.castShadow = true; g.add(body);

  const head = new T.Mesh(new T.SphereGeometry(0.15, 10, 8), matSkin);
  head.position.y = 1.53; head.castShadow = true; g.add(head);

  const legs = [];
  const legGeo = new T.BoxGeometry(0.16, 0.75, 0.16); legGeo.translate(0, -0.375, 0);
  for (const sx of [-1, 1]) {
    const l = new T.Mesh(legGeo, matDark);
    l.position.set(sx * 0.11, 0.75, 0); l.castShadow = true;
    g.add(l); legs.push(l);
  }
  const arms = [];
  const armGeo = new T.BoxGeometry(0.12, 0.58, 0.12); armGeo.translate(0, -0.29, 0);
  for (const sx of [-1, 1]) {
    const a = new T.Mesh(armGeo, matBody);
    a.position.set(sx * 0.3, 1.32, 0); a.castShadow = true;
    g.add(a); arms.push(a);
  }
  return { group: g, legs, arms };
}

function makeNameTag(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 30px system-ui, "PingFang SC", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.strokeText(text, 128, 34);
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, 128, 34);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace;
  const spr = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  spr.scale.set(1.9, 0.48, 1);
  spr.position.y = 2.1;
  return spr;
}

function createRemotePlayer(m) {
  if (!remoteGroup) { remoteGroup = new T.Group(); scene.add(remoteGroup); }
  const av = makeAvatar(m.c || '#7ab8ff');
  av.group.add(makeNameTag(m.n || '玩家'));
  remoteGroup.add(av.group);
  return {
    group: av.group, legs: av.legs, arms: av.arms,
    x: m.x, z: m.z, tx: m.x, tz: m.z, y: m.y || 0, ty: m.y || 0,
    yaw: m.yaw || 0, tyaw: m.yaw || 0, mode: m.m || 'walk',
    name: m.n || '玩家', color: m.c || '#7ab8ff',
    last: performance.now(), phase: 0, speed: 0, px: m.x, pz: m.z
  };
}

function removeRemote(id) {
  const rp = MP.players.get(id);
  if (!rp) return;
  MP.players.delete(id);
  if (rp.group.parent) rp.group.parent.remove(rp.group);
  disposeObj(rp.group);
  updatePlayersPill();
}

function clearRemotes() {
  for (const id of [...MP.players.keys()]) removeRemote(id);
}

function updatePlayersPill() {
  const p = el('players');
  if (!p) return;
  if (!MP.connected) { p.style.display = 'none'; return; }
  p.style.display = '';
  p.textContent = '👥 ' + (MP.players.size + 1) + ' 人在线';
}

function updateRemotes(dt, time) {
  const now = performance.now();
  for (const [id, rp] of [...MP.players]) {
    if (now - rp.last > 8000) { removeRemote(id); continue; }
    const k = Math.min(1, dt * 9);
    rp.x += (rp.tx - rp.x) * k;
    rp.z += (rp.tz - rp.z) * k;
    let dy = rp.tyaw - rp.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    rp.yaw += dy * k;
    if (!terrain) continue;
    const gy = rp.mode === 'fly' ? rp.y : terrain.heightAt(rp.x, rp.z);
    rp.group.position.set(rp.x, gy, rp.z);
    rp.group.rotation.y = rp.yaw;

    const moved = Math.hypot(rp.x - rp.px, rp.z - rp.pz) / Math.max(dt, 0.001);
    rp.px = rp.x; rp.pz = rp.z;
    rp.speed += (moved - rp.speed) * Math.min(1, dt * 4);
    const amp = clamp(rp.speed / 5, 0, 1) * 0.55;
    rp.phase += dt * (2 + rp.speed * 1.6);
    rp.legs[0].rotation.x = Math.sin(rp.phase) * amp;
    rp.legs[1].rotation.x = -Math.sin(rp.phase) * amp;
    rp.arms[0].rotation.x = -Math.sin(rp.phase) * amp * 0.7;
    rp.arms[1].rotation.x = Math.sin(rp.phase) * amp * 0.7;
  }
}

function mpSendChat(text) {
  if (!MP.connected || !MP.topic) {
    addChatLine('系统', '还没连上多人中继，稍等几秒', '#9fb6d6', true);
    return;
  }
  MP.client.publish(MP.topic, JSON.stringify({ t: 'c', id: MP.id, n: MP.name, c: MP.color, text: text.slice(0, 120) }));
  addChatLine(MP.name, text, MP.color, true);
}

function addChatLine(name, text, color, self) {
  const box = el('chatlog');
  if (!box) return;
  const div = document.createElement('div');
  div.className = 'chatline';
  div.innerHTML = '<b style="color:' + (color || '#9cf') + '">' + escapeHtml(name) + '</b>：' + escapeHtml(text);
  box.appendChild(div);
  while (box.children.length > 6) box.removeChild(box.firstChild);
  setTimeout(() => {
    div.style.opacity = '0';
    setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 1300);
  }, 16000);
}

/* ------------------------------------------------------------------ *
 *  主循环
 * ------------------------------------------------------------------ */
let fpsFrames = 0, fpsTime = 0;

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.1);
  const time = clock.elapsedTime;

  updateControls(dt);
  updateAnimals(dt, time);
  mpTick(performance.now());
  updateRemotes(dt, time);

  skyMesh.position.copy(camera.position);
  stars.position.copy(camera.position);
  sunDisc.position.copy(camera.position).addScaledVector(sunDir, 24000);

  renderer.render(scene, camera);

  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) {
    el('fps').textContent = Math.round(fpsFrames / fpsTime) + ' FPS';
    fpsFrames = 0; fpsTime = 0;
    updateStat();
    updatePlayersPill();
  }
}

/* ------------------------------------------------------------------ *
 *  启动
 * ------------------------------------------------------------------ */
function boot() {
  initScene();
  bindUI();
  bindInput();
  updateSun(state.hour);

  const q = state.quality;
  updateQualityButtons();
  el('hourRange').value = 10;

  loadPlace(PLACES[0]).then(() => {
    updateStat();
    initMultiplayer();
    // 调试：地址带 ?snap 时把画面 POST 给本地服务器（可选）
    if (location.search.indexOf('snap') >= 0) {
      setTimeout(async () => {
        try {
          const e = window.__earth;
          fetch('/snap', { method: 'POST', body: e.snapshot() });
          await new Promise((r) => setTimeout(r, 500));
          e.look(e.state.yaw + Math.PI, 0.06);
          await new Promise((r) => setTimeout(r, 700));
          fetch('/snap2', { method: 'POST', body: e.snapshot() });
        } catch (err) {}
      }, 2500);
    }
  });
  requestAnimationFrame(loop);

  window.__earth = {
    state, camera,
    get terrain() { return terrain; },
    get animals() { return animals; },
    get veg() { return vegGroup; },
    get renderer() { return renderer; },
    get scene() { return scene; },
    loadPlace,
    PLACES,
    setHour: (h) => { state.hour = h; updateSun(h); },
    look: (yaw, pitch) => { state.yaw = yaw; if (pitch !== undefined) state.pitch = pitch; },
    teleport: (x, z) => { camera.position.x = x; camera.position.z = z; },
    snapshot: () => { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); },
    MP, mpConnect, mpSendChat, mpOnPlaceChange,
    version: '1.0'
  };
}

window.addEventListener('load', boot);
})();
