// 一人称コントローラ。Source エンジン系の加速・摩擦モデルで、急に止まらない滑らかな移動。
// 視点は少し低め（子どもの目線）。しゃがみは無し。段差・階段は自動で上り下りする。

import * as THREE from 'three';
import { circleOverlaps, pushOut, type Box } from './collision';
import type { Input } from './input';
import type { Settings } from '../ui/settings';
import { PLAYER_R } from '../world/constants';
import { IS_TOUCH } from '../ui/device';

const HEIGHT = 1.45;
const EYE = 1.3;
const STEP_H = 0.3;
const GRAVITY = 17;
const JUMP_V = 4.8;
// スマホは画面が小さく速く感じるので、歩き・ダッシュとも約 2 割遅くする
const WALK = IS_TOUCH ? 3.0 : 3.8;
const SPRINT = IS_TOUCH ? 4.9 : 6.2;
const ACCEL = 11;
const AIR_ACCEL = 2.2;
const FRICTION = 7;
const STOP_SPEED = 1.4;

export interface StepEvent {
  footstep: boolean;
  landed: number;
  jumped: boolean;
}

export class PlayerController {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = true;
  private sprintLatch = false;
  private coyote = 0;
  private jumpBuffer = 0;
  private stepSmooth = 0;
  private bobPhase = 0;
  private stepDist = 0;
  private fovKick = 0;
  private roll = 0;

  get speed2D(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get isSprinting(): boolean {
    return this.sprintLatch;
  }

  teleport(x: number, y: number, z: number, yaw: number): void {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.stepSmooth = 0;
  }

  look(input: Input, s: Settings): void {
    const k = 0.0022 * s.sensitivity;
    this.yaw -= input.mouseDX * k;
    this.pitch -= input.mouseDY * k * (s.invertY ? -1 : 1);
    this.pitch = Math.max(-1.53, Math.min(1.53, this.pitch));
  }

  update(dt: number, input: Input, boxes: Box[], s: Settings): StepEvent {
    const ev: StepEvent = { footstep: false, landed: 0, jumped: false };
    let fwdKey = (input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (input.isDown('KeyS', 'ArrowDown') ? 1 : 0);
    let sideKey = (input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    // タッチのレバー：倒した量に応じて歩く速さが変わる（アナログ）
    let analog = 1;
    const am = Math.hypot(input.moveX, input.moveY);
    if (am > 0.05) {
      fwdKey = input.moveY;
      sideKey = input.moveX;
      analog = Math.min(1, am);
    }

    if (input.stickSprint && fwdKey > 0) {
      this.sprintLatch = true;
    } else if (s.sprintToggle) {
      if (input.wasPressed('ShiftLeft', 'ShiftRight')) this.sprintLatch = !this.sprintLatch;
      if (fwdKey <= 0) this.sprintLatch = false;
    } else {
      this.sprintLatch = input.isDown('ShiftLeft', 'ShiftRight') && fwdKey > 0;
    }

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let wx = fx * fwdKey + rx * sideKey;
    let wz = fz * fwdKey + rz * sideKey;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const maxSpeed = this.sprintLatch ? SPRINT : WALK * analog;

    if (input.wasPressed('Space')) this.jumpBuffer = 0.12;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? 0.1 : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vel.y = JUMP_V;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      ev.jumped = true;
    }

    if (this.grounded) {
      const sp = this.speed2D;
      if (sp > 0) {
        const drop = Math.max(sp, STOP_SPEED) * FRICTION * dt;
        const ns = Math.max(0, sp - drop) / sp;
        this.vel.x *= ns;
        this.vel.z *= ns;
      }
      this.accelerate(wx, wz, wl > 0 ? maxSpeed : 0, ACCEL, dt);
    } else {
      this.accelerate(wx, wz, wl > 0 ? maxSpeed : 0, AIR_ACCEL, dt);
    }

    const wasGrounded = this.grounded;
    const fallSpeed = -this.vel.y;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < steps; i++) this.physicsStep(dt / steps, boxes);
    if (!wasGrounded && this.grounded && fallSpeed > 3) ev.landed = fallSpeed;

    const sp = this.speed2D;
    if (this.grounded && sp > 0.5) {
      this.stepDist += sp * dt;
      this.bobPhase += sp * dt * 2.3;
      if (this.stepDist > (this.sprintLatch ? 0.7 : 0.55)) { this.stepDist = 0; ev.footstep = true; }
    }
    const kickTarget = s.cameraFx && this.sprintLatch && sp > 4.5 ? 7 : 0;
    this.fovKick += (kickTarget - this.fovKick) * Math.min(1, dt * 6);
    const rollTarget = s.cameraFx ? -sideKey * 0.012 * Math.min(1, sp / WALK) : 0;
    this.roll += (rollTarget - this.roll) * Math.min(1, dt * 8);
    this.stepSmooth *= Math.exp(-dt * 14);
    return ev;
  }

  private accelerate(wx: number, wz: number, wishSpeed: number, accel: number, dt: number) {
    if (wishSpeed <= 0) return;
    const add = wishSpeed - (this.vel.x * wx + this.vel.z * wz);
    if (add <= 0) return;
    const a = Math.min(accel * wishSpeed * dt, add);
    this.vel.x += wx * a;
    this.vel.z += wz * a;
  }

  private physicsStep(dt: number, boxes: Box[]) {
    const feet = this.pos.y;
    const stepH = this.grounded ? STEP_H : 0.1;
    const p = { x: this.pos.x + this.vel.x * dt, z: this.pos.z + this.vel.z * dt };

    for (let iter = 0; iter < 3; iter++) {
      let any = false;
      for (const b of boxes) {
        if (b.maxY <= feet + stepH || b.minY >= feet + HEIGHT) continue;
        const n = pushOut(b, p, PLAYER_R);
        if (!n) continue;
        any = true;
        const vn = this.vel.x * n.nx + this.vel.z * n.nz;
        if (vn < 0) { this.vel.x -= vn * n.nx; this.vel.z -= vn * n.nz; }
      }
      if (!any) break;
    }
    this.pos.x = p.x;
    this.pos.z = p.z;

    this.vel.y -= GRAVITY * dt;
    let newFeet = feet + this.vel.y * dt;
    let ground = -Infinity;
    for (const b of boxes) {
      if (b.maxY > feet + stepH + 1e-4) continue;
      if (!circleOverlaps(b, p.x, p.z, PLAYER_R * 0.75)) continue;
      ground = Math.max(ground, b.maxY);
    }
    if (this.vel.y <= 0) {
      if (newFeet <= ground) {
        newFeet = ground;
        this.vel.y = 0;
        this.grounded = true;
      } else if (this.grounded && feet - ground <= STEP_H + 0.03) {
        newFeet = ground;
        this.vel.y = 0;
      } else {
        this.grounded = false;
      }
    } else {
      this.grounded = false;
      for (const b of boxes) {
        if (b.minY < feet + HEIGHT - 0.01 || newFeet + HEIGHT <= b.minY) continue;
        if (!circleOverlaps(b, p.x, p.z, PLAYER_R * 0.9)) continue;
        newFeet = b.minY - HEIGHT;
        this.vel.y = 0;
      }
    }
    const dy = newFeet - feet;
    if (this.grounded && Math.abs(dy) > 0.03 && Math.abs(dy) < STEP_H + 0.05) this.stepSmooth -= dy;
    this.stepSmooth = Math.max(-0.4, Math.min(0.4, this.stepSmooth));
    this.pos.y = newFeet;
  }

  applyCamera(cam: THREE.PerspectiveCamera, s: Settings): void {
    const bob = s.cameraFx && this.grounded ? Math.sin(this.bobPhase * 2) * 0.022 * Math.min(1, this.speed2D / WALK) : 0;
    cam.position.set(this.pos.x, this.pos.y + EYE + this.stepSmooth + bob, this.pos.z);
    cam.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    const fov = s.fov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
