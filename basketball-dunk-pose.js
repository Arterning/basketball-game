import { MathUtils, Quaternion, Vector3 } from "three"
import { aimArmAtWrist, armReach } from "./basketball-shot-pose.js"

const up = new Vector3(0, 1, 0)
const rimCenter = new Vector3()
const desired = new Vector3()
const center = new Vector3()
const safeCenter = new Vector3()
const wrist = new Vector3()
const bend = new Vector3()
const fingers = new Vector3()
const followPose = [new Quaternion(), new Quaternion(), new Quaternion()]
const gripOffsets = [new Vector3(), new Vector3()]

export function chooseDunkStyle() {
  return Math.random() < 0.5 ? "twoHand" : "tomahawk"
}

export function dunkLabel(style) {
  return style === "tomahawk" ? "单手战斧扣篮" : "双手暴扣"
}

export function dunkReleaseHeight(actor, rim) {
  return rim.y + 0.18 - (1.76 + actor.rig.position.y) * actor.root.scale.y
}

export function applyDunkGrip(actor, style, origin, rim, progress, result, follow = 0) {
  const oneHand = style === "tomahawk"
  const raise = MathUtils.smoothstep(progress, 0.06, 0.67)
  const drive = MathUtils.smoothstep(progress, 0.66, 1)
  safeCenter.set(oneHand ? 0.25 : 0, 1.36 + 0.27 * raise, 0.24)
  desired.set(oneHand ? 0.24 + 0.16 * raise : 0, 1.34 + 0.44 * raise,
    oneHand ? 0.29 - 0.24 * raise : 0.31 - 0.05 * raise)
  actor.torso.worldToLocal(rimCenter.copy(rim).addScaledVector(up, 0.18))
  desired.lerp(rimCenter, drive)
  desired.lerp(actor.torso.worldToLocal(center.copy(origin)), 1 - MathUtils.smoothstep(progress, 0, 0.22))

  for (let i = oneHand ? 1 : 0; i < 2; i++) {
    gripOffsets[i].set((i ? 1 : -1) * (oneHand ? 0.032 : 0.121), oneHand ? -0.150 : -0.089, -0.038)
    gripOffsets[i].y /= actor.root.scale.y
  }
  // Keep the ball within the reach of every gripping hand, including during the gather.
  let low = 0
  let high = 1
  for (let step = 0; step < 9; step++) {
    const fraction = (low + high) / 2
    center.lerpVectors(safeCenter, desired, fraction)
    let reachable = true
    for (let i = oneHand ? 1 : 0; i < 2; i++) {
      wrist.copy(center).add(gripOffsets[i])
      if (wrist.distanceToSquared(actor.arms[i].position) > armReach ** 2) reachable = false
    }
    if (reachable) low = fraction
    else high = fraction
  }
  center.lerpVectors(safeCenter, desired, low)
  for (let i = oneHand ? 1 : 0; i < 2; i++) {
    wrist.copy(center).add(gripOffsets[i])
    bend.set(i ? 0.74 : -0.74, -0.55, 0.24)
    fingers.copy(gripOffsets[i]).negate()
    const arm = actor.arms[i].quaternion
    const elbow = actor.elbows[i].quaternion
    const hand = actor.hands[i].quaternion
    followPose[0].copy(arm)
    followPose[1].copy(elbow)
    followPose[2].copy(hand)
    aimArmAtWrist(actor, i, wrist, bend, fingers)
    arm.slerp(followPose[0], follow)
    elbow.slerp(followPose[1], follow)
    hand.slerp(followPose[2], follow)
  }
  if (oneHand) {
    const arm = actor.arms[0].quaternion
    const elbow = actor.elbows[0].quaternion
    followPose[0].copy(arm)
    followPose[1].copy(elbow)
    actor.arms[0].rotation.set(-0.40 - 0.35 * drive, 0, -0.24 - 0.98 * raise)
    actor.elbows[0].rotation.set(-0.46 + 0.26 * raise, 0, 0)
    actor.hands[0].rotation.set(0, 0, 0)
    arm.slerp(followPose[0], follow)
    elbow.slerp(followPose[1], follow)
  }
  if (result) actor.torso.localToWorld(result.copy(center))
}
