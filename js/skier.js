// Skifahrer-Modell mit Posen (Hocke, aufrecht/bremsen, Sprung, Sturz)
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

export class Skier {
  constructor(opts = {}) {
    const ghost = !!opts.ghost;
    this.root = new THREE.Group();     // Position am Boden, Richtung = Fahrtrichtung (+z lokal)
    this.body = new THREE.Group();     // Neigung (Kurvenlage, Hangneigung)
    this.root.add(this.body);
    const M = (color, extra = {}) => ghost
      ? new THREE.MeshLambertMaterial({ color: 0x66aaff, transparent: true, opacity: 0.35, depthWrite: false })
      : new THREE.MeshPhongMaterial({ color, shininess: 60, specular: 0x333333, ...extra });
    const suitA = M(opts.suit || 0xd81e2c), suitB = M(0xffffff), dark = M(0x1a1d24), helmet = M(opts.helmet || 0xf5f5f5, { shininess: 120 });
    const skiM = M(0x111318, { shininess: 90 }), tipM = M(0xd81e2c), poleM = M(0xc8cdd5), visor = M(0x202a3a, { shininess: 200, specular: 0x8899bb });
    this.mats = [suitA, suitB, dark, helmet, skiM, tipM, poleM, visor];
    const add = (geo, mat, parent = this.body) => { const m = new THREE.Mesh(geo, mat); m.castShadow = !ghost; parent.add(m); return m; };

    // Ski
    this.skis = [];
    for (const sx of [-0.15, 0.15]) {
      const g = new THREE.Group(); g.position.x = sx; this.body.add(g);
      add(new THREE.BoxGeometry(0.075, 0.025, 2.05), skiM, g).position.set(0, 0.012, 0.12);
      const tip = add(new THREE.BoxGeometry(0.075, 0.025, 0.22), tipM, g); tip.position.set(0, 0.05, 1.2); tip.rotation.x = -0.45;
      add(new THREE.BoxGeometry(0.11, 0.05, 0.3), dark, g).position.set(0, 0.04, 0.0); // Bindung
      this.skis.push(g);
    }
    // Schuhe
    this.boots = [-0.15, 0.15].map(sx => { const b = add(new THREE.BoxGeometry(0.13, 0.2, 0.3), dark); b.position.set(sx, 0.15, 0.02); return b; });
    // Gliedmassen (Kapseln, werden pro Frame zwischen Gelenke gesetzt)
    const limb = (r, len, mat) => { const m = add(new THREE.CapsuleGeometry(r, len, 4, 8), mat); m.userData.len = len; m.userData.r = r; return m; };
    this.shin = [limb(0.065, 0.38, suitA), limb(0.065, 0.38, suitA)];
    this.thigh = [limb(0.085, 0.36, suitA), limb(0.085, 0.36, suitA)];
    this.torso = limb(0.17, 0.36, suitA);
    this.stripe = limb(0.172, 0.2, suitB);
    this.upperArm = [limb(0.055, 0.26, suitA), limb(0.055, 0.26, suitA)];
    this.foreArm = [limb(0.05, 0.24, suitA), limb(0.05, 0.24, suitA)];
    this.glove = [add(new THREE.SphereGeometry(0.055, 8, 6), dark), add(new THREE.SphereGeometry(0.055, 8, 6), dark)];
    this.pole = [limb(0.012, 1.15, poleM), limb(0.012, 1.15, poleM)];
    this.basket = [add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8), dark), add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8), dark)];
    this.head = add(new THREE.SphereGeometry(0.145, 14, 10), helmet);
    this.visor = add(new THREE.SphereGeometry(0.147, 14, 8, -0.9, 1.8, 1.25, 0.6), visor);
    this.spoiler = add(new THREE.BoxGeometry(0.08, 0.03, 0.12), helmet);
    this.pose = { u: 0, lean: 0, air: 0, crash: 0, spread: 0 };
  }

  static place(mesh, a, b) {
    const d = b.clone().sub(a), l = d.length();
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / (l || 1)));
    mesh.scale.set(1, Math.max(0.2, l / (mesh.userData.len + 2 * mesh.userData.r)), 1);
  }

  // u: 0 = Hocke, 1 = aufrecht. air: Sprunghaltung, crash: Sturz
  update(p) {
    Object.assign(this.pose, p);
    const { u, air, crash } = this.pose;
    const lerp = (a, b, t) => a + (b - a) * t;
    const ankleA = lerp(0.78, 0.28, u) - air * 0.1;   // Schienbein nach vorn
    const thighA = lerp(-1.12, -0.32, u) + air * 0.25; // Oberschenkel nach hinten
    const torsoA = lerp(1.38, 0.22, u) - air * 0.15;   // Oberkörper nach vorn
    const kneeIn = 0;
    for (let k = 0; k < 2; k++) {
      const sx = k ? 0.15 : -0.15;
      const ankle = V(sx, 0.2, 0.02);
      const knee = ankle.clone().add(V(kneeIn, Math.cos(ankleA) * 0.44, Math.sin(ankleA) * 0.44));
      const hip = knee.clone().add(V(-sx * 0.25, Math.cos(thighA) * 0.44, Math.sin(thighA) * 0.44));
      Skier.place(this.shin[k], ankle, knee);
      Skier.place(this.thigh[k], knee, hip);
      if (k === 0) this._hipL = hip; else this._hipR = hip;
    }
    const hipC = this._hipL.clone().add(this._hipR).multiplyScalar(0.5);
    const sh = hipC.clone().add(V(0, Math.cos(torsoA) * 0.56, Math.sin(torsoA) * 0.56));
    Skier.place(this.torso, hipC, sh);
    Skier.place(this.stripe, hipC.clone().lerp(sh, 0.35), hipC.clone().lerp(sh, 0.75));
    this.stripe.scale.x = this.stripe.scale.z = 1.01;
    // Kopf
    const headP = sh.clone().add(V(0, lerp(0.1, 0.24, u), lerp(0.16, 0.04, u)));
    this.head.position.copy(headP); this.visor.position.copy(headP); this.visor.rotation.set(-lerp(0.2, 0, u), 0, 0);
    this.spoiler.position.copy(headP).add(V(0, lerp(0.06, 0.1, u), lerp(-0.13, -0.14, u)));
    // Arme: in der Hocke Hände vor dem Gesicht, Stöcke unter den Armen nach hinten
    for (let k = 0; k < 2; k++) {
      const sx = k ? 1 : -1;
      const shoulder = sh.clone().add(V(sx * 0.2, -0.02, 0));
      const hand = shoulder.clone().add(V(sx * lerp(-0.08, 0.12, u), lerp(-0.12, -0.55, u), lerp(0.36, 0.22, u)));
      if (air) hand.add(V(sx * 0.05 * air, 0.05 * air, -0.05 * air));
      if (crash) hand.add(V(sx * 0.4 * crash, 0.3 * crash, 0));
      const elbow = shoulder.clone().lerp(hand, 0.5).add(V(sx * lerp(0.14, 0.12, u), lerp(-0.08, 0, u), lerp(-0.05, -0.08, u)));
      Skier.place(this.upperArm[k], shoulder, elbow);
      Skier.place(this.foreArm[k], elbow, hand);
      this.glove[k].position.copy(hand);
      const poleDir = V(sx * lerp(0.18, 0.12, u), lerp(0.35, -0.95, u), lerp(-1, -0.25, u)).normalize();
      const tip = hand.clone().addScaledVector(poleDir, 1.25);
      Skier.place(this.pole[k], hand, tip);
      this.basket[k].position.copy(hand.clone().addScaledVector(poleDir, 1.12));
      this.basket[k].quaternion.copy(this.pole[k].quaternion);
    }
    // Ski: im Sprung Spitzen leicht hoch
    for (const s of this.skis) s.rotation.x = -air * 0.12;
  }

  setVisible(v) { this.root.visible = v; }
}
