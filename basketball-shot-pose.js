import { MathUtils, Quaternion, Vector3 } from "three"

const upperLength = 0.255
const lowerLength = Math.hypot(0.247, 0.011)
export const armReach = upperLength + lowerLength - 0.001
const down = new Vector3(0, -1, 0)
const lowerRest = new Vector3(0, -0.247, 0.011).normalize()
const ballCenter = new Vector3()
const wrist = new Vector3()
const axis = new Vector3()
const bend = new Vector3()
const upper = new Vector3()
const lower = new Vector3()
const fingers = new Vector3()
const flick = new Vector3(0.04, -0.92, 0.70).normalize()
const inverse = new Quaternion()
const forearm = new Quaternion()

function shotCenter(lift, extension, result) {
  return result.set(0.105 + 0.035 * extension, 1.39 + 0.18 * lift + 0.33 * extension,
    0.31 + 0.035 * lift - 0.12 * extension)
}

export function shotBallPosition(actor, lift, extension, result) {
  return actor.torso.localToWorld(shotCenter(lift, extension, result))
}

function aimShootingArm(actor, index, extension, guideRelease, snap) {
  const shooting = index === 1
  wrist.copy(ballCenter)
  if (shooting) {
    wrist.y -= 0.108
    wrist.z -= 0.045
    fingers.set(0.04, 0.11, 1)
  } else {
    wrist.x -= 0.113 + guideRelease * 0.25
    wrist.y -= 0.04 + guideRelease * 0.19
    fingers.set(0.18, 1, 0.34)
  }

  bend.set(shooting ? 0.12 * (1 - extension) : -0.55, -1, 0.16)
  aimArmAtWrist(actor, index, wrist, bend, fingers, shooting ? snap : null)
}

export function aimArmAtWrist(actor, index, target, elbowDirection, fingerDirection, snap = null) {
  const arm = actor.arms[index]
  const elbow = actor.elbows[index]
  const hand = actor.hands[index]
  axis.subVectors(target, arm.position)
  const distance = MathUtils.clamp(axis.length(), 0.009, armReach)
  axis.normalize()
  const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance)
  const offset = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2))
  bend.copy(elbowDirection).addScaledVector(axis, -bend.dot(axis)).normalize()
  upper.copy(axis).multiplyScalar(along).addScaledVector(bend, offset)
  lower.copy(axis).multiplyScalar(distance).sub(upper)
  arm.quaternion.setFromUnitVectors(down, upper.normalize())
  forearm.setFromUnitVectors(lowerRest, lower.normalize())
  inverse.copy(arm.quaternion).invert()
  elbow.quaternion.copy(inverse).multiply(forearm)
  fingers.copy(fingerDirection)
  if (snap !== null) fingers.addScaledVector(lower, -fingers.dot(lower)).normalize().lerp(flick, snap)
  fingers.normalize().applyQuaternion(inverse.copy(forearm).invert())
  hand.quaternion.setFromUnitVectors(down, fingers)
}

export function applyShotPose(actor, lift, extension, followThrough) {
  shotCenter(lift, extension, ballCenter)
  const guideRelease = MathUtils.smoothstep(extension, 0.48, 0.94)
  aimShootingArm(actor, 0, extension, guideRelease, 0)
  aimShootingArm(actor, 1, extension, guideRelease, followThrough)
}
