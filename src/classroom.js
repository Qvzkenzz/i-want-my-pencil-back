import * as THREE from 'three';
import { getModel, bakeStatic, instanceModel, uniqueMaterials, Rig, compactRig } from './models.js';
import { textTexture, clamp, lerp, sstep, easeOutCubic, smooth } from './core.js';
import { makePane } from './fx.js';

export const SEAT_X = [-2.7, -0.9, 0.9, 2.7];
export const SEAT_Z = [0.6, -0.9, -2.4];
export const PLAYER_SEAT = new THREE.Vector3(2.7, 0, -0.9);
export const TARGET_PANE_CENTER = new THREE.Vector3(4.575, 1.38, 0.35);

function paperTexture() {
  const c = document.createElement('canvas'); c.width = 420; c.height = 594;
  const g = c.getContext('2d');
  g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, 420, 594);
  g.strokeStyle = '#bcd3ea'; g.lineWidth = 2;
  for (let y = 90; y < 594; y += 30) { g.beginPath(); g.moveTo(20, y); g.lineTo(400, y); g.stroke(); }
  g.strokeStyle = '#f0a0a0'; g.beginPath(); g.moveTo(52, 0); g.lineTo(52, 594); g.stroke();
  g.fillStyle = '#26303d'; g.font = 'bold 34px Itim, sans-serif'; g.fillText('MATHS TEST', 110, 52);
  g.font = '22px Itim, sans-serif';
  g.fillText('Name: Sam  ', 62, 114);
  g.fillText('1)  37 × 48 = ?', 62, 174);
  g.fillText('2)  Solve 3x + 7 = 2x − 5', 62, 234);
  g.fillText('3)  √(144) + 2³ = ?', 62, 294);
  g.fillText('4)  Area of a circle, r = 7', 62, 354);
  // scribbles of frustration
  g.strokeStyle = '#3b3b3b'; g.lineWidth = 2;
  for (let k = 0; k < 3; k++) {
    g.beginPath(); let x = 90 + k * 90, y = 196;
    g.moveTo(x, y); for (let i = 0; i < 26; i++) g.lineTo(x + Math.random() * 70, y + Math.random() * 18 - 4); g.stroke();
  }
  g.fillStyle = '#d23b3b'; g.font = 'bold 120px Chewy, sans-serif'; g.fillText('?', 300, 520);
  g.font = '40px Chewy, sans-serif'; g.fillText('??', 190, 450);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function buildClassroom() {
  const group = new THREE.Group(); group.name = 'classroom';
  const room = getModel('M_classroom');
  // board text
  const board = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.2), new THREE.MeshLambertMaterial({
    map: textTexture('', { w: 1024, h: 320, color: '#f4f4ee', font: 'Gochi Hand, Itim', size: 74, lines: ['MATHS TEST  -  NO TALKING!', 'Time left: 5 min    x² + 2x = 15'] }), transparent: true,
  }));
  board.position.set(0, 1.68, 3.93); board.rotation.y = Math.PI;
  group.add(bakeStatic(room), board);

  // outside (seen through windows)
  const out = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: '#76b046' }));
  out.rotation.x = -Math.PI / 2; out.position.set(150, -0.03, 0); out.receiveShadow = true; group.add(out);
  const trees = [];
  for (let i = 0; i < 26; i++) {
    const x = 12 + Math.random() * 60, z = (Math.random() - 0.5) * 80, s = 1 + Math.random() * 0.8;
    trees.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6), new THREE.Vector3(s, s, s)));
  }
  group.add(instanceModel('M_tree', trees));
  const fence = [];
  for (let z = -30; z < 30; z += 3.1) fence.push(new THREE.Matrix4().compose(new THREE.Vector3(10, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), new THREE.Vector3(1, 1, 1)));
  group.add(instanceModel('M_fence', fence));

  // window panes (3 windows x 4 panes)
  const panes = [];
  const wx = 4.575;
  for (const zc of [2.2, 0, -2.2]) {
    for (const [z0, z1] of [[zc - 0.67, zc - 0.025], [zc + 0.025, zc + 0.67]]) {
      for (const [y0, y1] of [[0.93, 1.825], [1.875, 2.36]]) {
        const p = makePane(z1 - z0, y1 - y0);
        p.position.set(wx, (y0 + y1) / 2, (z0 + z1) / 2); p.rotation.y = Math.PI / 2;
        group.add(p); panes.push(p);
      }
    }
  }
  const targetPane = panes.find((p) => Math.abs(p.position.z - 0.3475) < 0.01 && p.position.y < 1.5);

  // desks + chairs (static, baked)
  const deskGroup = new THREE.Group();
  for (const x of SEAT_X) for (const z of SEAT_Z) {
    const d = getModel('M_desk'); d.position.set(x, 0, z + 0.5); d.rotation.y = Math.PI; deskGroup.add(d);
    if (!(x === PLAYER_SEAT.x && z === PLAYER_SEAT.z)) { const c = getModel('M_chair'); c.position.set(x, 0, z - 0.06); deskGroup.add(c); }
  }
  group.add(bakeStatic(deskGroup));
  const playerChair = getModel('M_chair'); playerChair.position.set(PLAYER_SEAT.x, 0, PLAYER_SEAT.z - 0.06); group.add(playerChair);

  // test papers
  const paperTex = paperTexture();
  const paperGeo = new THREE.PlaneGeometry(0.21, 0.297); paperGeo.rotateX(-Math.PI / 2); paperGeo.rotateY(Math.PI);
  const paper = new THREE.Mesh(paperGeo, new THREE.MeshLambertMaterial({ map: paperTex }));
  paper.position.set(PLAYER_SEAT.x, 0.753, PLAYER_SEAT.z + 0.42); paper.rotation.y = 0.12; paper.receiveShadow = true; group.add(paper);
  const plain = new THREE.MeshLambertMaterial({ color: '#f7f6f0' });
  for (const x of SEAT_X) for (const z of SEAT_Z) {
    if (x === PLAYER_SEAT.x && z === PLAYER_SEAT.z) continue;
    const p = new THREE.Mesh(paperGeo, plain); p.position.set(x, 0.752, z + 0.42); p.rotation.y = (Math.random() - 0.5) * 0.3; group.add(p);
  }

  // classmates
  const tops = ['#3d7dd8', '#46a35e', '#f0b429', '#8e5cc7', '#2bb3b1', '#ef7aa1', '#6d6875', '#e07b39', '#1d3557', '#c1121f', '#90be6d'];
  const hairs = ['#2b1d14', '#e2b65c', '#7a3e1d', '#1a1a1a', '#b5651d', '#3a2a1a', '#d9a066', '#141414', '#5b3a29', '#c97b3a', '#2b1d14'];
  const skins = ['#f1c29a', '#d9a37c', '#a26e4c', '#f6d2b4', '#7c5136', '#e8b48e'];
  const mates = [];
  let k = 0;
  for (const x of SEAT_X) for (const z of SEAT_Z) {
    if (x === PLAYER_SEAT.x && z === PLAYER_SEAT.z) continue;
    const model = uniqueMaterials(getModel('M_student'));
    model.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.material.name;
      if (n === 'student_top' || n === 'student_pocket') o.material.color.set(tops[k % tops.length]).offsetHSL(0, 0, n === 'student_pocket' ? -0.08 : 0);
      if (n === 'student_hair') o.material.color.set(hairs[k % hairs.length]);
      if (n === 'skin') o.material.color.set(skins[(k * 7) % skins.length]);
      if (n === 'student_pants') o.material.color.set(['#33508f', '#3b3b40', '#5a4a3a', '#2f4f4f'][k % 4]);
      if (/eye|brow|mouth|ear|nose|button/.test(o.name)) o.castShadow = false;
    });
    const r = new Rig('student', model);
    const s = 0.93 + ((k * 37) % 10) / 100;
    model.scale.setScalar(s);
    r.root.position.set(x, 0, z);
    r.sit(0.47);
    r.root.updateMatrixWorld(true);
    compactRig(r, ['head', 'armR', 'torso']);
    r.seed = k * 1.7;
    group.add(r.root); mates.push(r); k++;
  }

  // player + teacher + pencil
  const player = new Rig('student');
  player.root.position.copy(PLAYER_SEAT);
  player.sit(0.47);
  group.add(player.root);
  const teacher = new Rig('teacher');
  teacher.root.position.set(-0.4, 0, 3.35);
  group.add(teacher.root);
  const pencil = getModel('M_pencil');
  group.add(pencil);

  return { group, panes, targetPane, mates, player, teacher, pencil, paper, playerChair };
}

/* ---- per-frame classroom life ---- */
export function animateMates(c, t, lookAt = null, lookAmt = 0) {
  const tmp = new THREE.Vector3();
  for (const m of c.mates) {
    const w = Math.sin(t * 7 + m.seed) * 0.08 + Math.sin(t * 2.3 + m.seed * 3) * 0.05;
    m.r('forearmR', -0.95 + w, 0, 0); m.r('armR', -0.75 + w * 0.3, 0, -0.12);
    let hy = Math.sin(t * 0.4 + m.seed) * 0.12, hx = 0.32;
    if (lookAt && lookAmt > 0) {
      m.root.getWorldPosition(tmp);
      const dx = lookAt.x - tmp.x, dz = lookAt.z - tmp.z;
      const yaw = clamp(Math.atan2(dx, dz), -1.4, 1.4);
      hy = lerp(hy, yaw, lookAmt); hx = lerp(hx, -0.05, lookAmt);
      m.p.torso.rotation.y = yaw * 0.35 * lookAmt;
    } else m.p.torso.rotation.y = 0;
    m.p.head.rotation.set(hx, hy, 0);
  }
}
