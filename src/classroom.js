import * as THREE from 'three';
import { getModel, bakeStatic, instanceModel, instanceVariants, Char } from './models.js';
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
  group.add(instanceVariants([['N_tree_green', 2], ['N_tree_orange', 1], ['N_tree_lime', 1], ['N_pine_a', 1]], trees));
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
  SEAT.y = chairSeatHeight();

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

  // classmates: two Hyper3D Rodin kids (rigged + animated by Rodin), alternating, each with its own sitting clip
  const mates = [];
  let k = 0;
  for (const x of SEAT_X) for (const z of SEAT_Z) {
    if (x === PLAYER_SEAT.x && z === PLAYER_SEAT.z) continue;
    const m = new Char(k % 2 ? 'mate2' : 'mate1');
    m.root.position.set(x, 0, z);
    m.root.rotation.y = (Math.random() - 0.5) * 0.12;
    const clip = ['sit', 'fidget', 'sit', 'sit'][k % 4];
    sitDown(m, clip, SEAT.y);
    m.play(clip, { fade: 0, at: Math.random() * m.duration(clip), speed: 0.85 + Math.random() * 0.3 });
    m.seed = k * 1.7;
    group.add(m.root); mates.push(m); k++;
  }

  // player + teacher + pencil
  const player = new Char('student');
  player.root.position.copy(PLAYER_SEAT);
  const pencil = getModel('M_pencil');
  // pencil held between the fingers of the right hand, pointing forward (tip -Y -> +Z)
  const knuckle = player.bindPos('RightHandMiddle1'), wrist = player.bindPos('RightHand');
  const grip = wrist.clone().lerp(knuckle, 0.75);
  player.attach(pencil, 'RightHand', grip, new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
  sitDown(player, 'fidget', SEAT.y);
  player.play('fidget', { fade: 0, speed: 0.55 });
  group.add(player.root);
  const teacher = new Char('teacher');
  teacher.root.position.set(-0.4, 0, 3.35);
  teacher.play('point', { fade: 0, speed: 0.6 });
  group.add(teacher.root);

  return { group, panes, targetPane, mates, player, teacher, pencil, paper, playerChair };
}

export const SEAT = { y: 0.47 };
function chairSeatHeight() {
  const c = getModel('M_chair'); c.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(new THREE.Vector3(0, 2, 0.06), new THREE.Vector3(0, -1, 0));
  const hits = rc.intersectObject(c, true);
  return hits.length ? hits[0].point.y : 0.45;
}
/** lower a character so its pelvis rests on a seat of height y while playing a sitting clip */
export function sitDown(ch, clip, y) {
  ch.model.position.y = 0;
  ch.pose(clip, 0.1);
  const hips = ch.worldOf('Hips').y - ch.root.position.y;
  ch.sitY = y - (hips - ch.H * 0.045);
  ch.model.position.y = ch.sitY;
}

/* ---- per-frame classroom life ---- */
export function animateMates(c, dt, t, lookAt = null, lookAmt = 0) {
  const tmp = new THREE.Vector3();
  for (const m of c.mates) {
    let hy = Math.sin(t * 0.4 + m.seed) * 0.25, sy = 0;
    if (lookAt && lookAmt > 0) {
      m.root.getWorldPosition(tmp);
      const yaw = clamp(Math.atan2(lookAt.x - tmp.x, lookAt.z - tmp.z) - m.root.rotation.y, -1.5, 1.5);
      hy = lerp(hy, yaw, lookAmt); sy = yaw * 0.4 * lookAmt;
    }
    m.headYaw = hy; m.spineYaw = sy;
    m.update(dt);
  }
}
