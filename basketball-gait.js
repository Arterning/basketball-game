import * as THREE from "three"

const thighLength = 0.404
const shinLength = 0.414
const stance = 0.57
const strideLength = 0.86

export const runSpeed = 4.95
export const sprintSpeed = 10.7
export const strideRadiansPerMeter = Math.PI / strideLength

const ankle = new THREE.Vector3()
const direction = new THREE.Vector3()
const bend = new THREE.Vector3()
const thigh = new THREE.Vector3()
const shin = new THREE.Vector3()
const right = new THREE.Vector3()
const up = new THREE.Vector3()
const forward = new THREE.Vector3()
const frame = new THREE.Matrix4()

function aimLeg(leg, knee, foot, x, y, z) {
  ankle.set(x, y, z)
  const distance = Math.min(thighLength + shinLength - 0.001, ankle.length())
  direction.copy(ankle).normalize()
  const along = (thighLength ** 2 - shinLength ** 2 + distance ** 2) / (2 * distance)
  const kneeOffset = Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2))

  // Bend the knee toward the toes in the actor's local space.
  bend.set(0, 0, 1).addScaledVector(direction, -direction.z).normalize()
  thigh.copy(direction).multiplyScalar(along).addScaledVector(bend, kneeOffset)
  shin.copy(direction).multiplyScalar(distance).sub(thigh).normalize()
  thigh.normalize()
  right.crossVectors(thigh, shin).normalize()
  up.copy(thigh).negate()
  forward.crossVectors(right, up)
  leg.quaternion.setFromRotationMatrix(frame.makeBasis(right, up, forward))
  knee.rotation.set(Math.acos(THREE.MathUtils.clamp(thigh.dot(shin), -1, 1)), 0, 0)

  // Counter-rotate the ankle to keep the sole flat during the plant.
  foot.quaternion.copy(leg.quaternion).multiply(knee.quaternion).invert()
}

export function applyCourtSteps(actor, velocity, cycle, defending, runPose) {
  const speed = Math.hypot(velocity.x, velocity.z)
  const yaw = actor.root.rotation.y
  const x = (velocity.x * Math.cos(yaw) - velocity.z * Math.sin(yaw)) / speed
  const z = (velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw)) / speed
  const sprint = THREE.MathUtils.smoothstep(speed, runSpeed, sprintSpeed)
  const intensity = THREE.MathUtils.smoothstep(speed, 0.3, 3.6)
  const reach = (defending ? 0.32 : runPose ? 0.43 + 0.08 * sprint : 0.38 + 0.07 * sprint) * intensity
  const lift = (defending ? 0.13 : runPose ? 0.26 + 0.08 * sprint : 0.21 + 0.07 * sprint) * intensity
  const support = runPose && !defending ? 0.46 - sprint * 0.04 : stance
  const bob = runPose && !defending ? (0.035 + 0.022 * sprint) * intensity *
    Math.cos(2 * cycle - 0.3) : 0
  if (runPose) {
    actor.rig.position.y += bob
    actor.waist.rotation.x += (defending ? 0.07 : 0.14 + 0.16 * sprint) * z * intensity
    actor.waist.rotation.z += -x * (defending ? 0.12 : 0.19) * intensity
    actor.waist.rotation.y += Math.sin(cycle) * (defending ? 0.055 : 0.14) * intensity * Math.abs(z)
  }

  const cadence = defending ? 1.23 : 1
  for (const [index, leg] of actor.legs.entries()) {
    const side = index === 0 ? -1 : 1
    const phase = THREE.MathUtils.euclideanModulo(cycle * cadence / (Math.PI * 2) + index * 0.5, 1)
    const swing = Math.max(0, (phase - support) / (1 - support))
    const reachAtPhase = phase < support
      ? (runPose ? Math.cos(Math.PI * phase / support) : 1 - 2 * phase / support)
      : -1 + 2 * THREE.MathUtils.smoothstep(swing, 0, 1)

    // Shift a planted foot backward as the player advances, then lift and
    // drive it into the next step. The defender keeps a wider base.
    aimLeg(leg, actor.knees[index], actor.feet[index],
      side * (defending ? 0.16 : 0.045) + x * reach * reachAtPhase,
      -(defending ? 0.62 : 0.69) - bob + Math.sin(Math.PI * swing) * lift,
      (defending ? 0.10 : 0.045) + z * reach * reachAtPhase)
    if (runPose && !defending) {
      const toeOff = THREE.MathUtils.smoothstep(phase, support * 0.65, support) *
        (1 - THREE.MathUtils.smoothstep(swing, 0, 0.49))
      actor.feet[index].rotateX(toeOff * (0.31 + 0.18 * sprint) * intensity)
    }
    if (runPose?.swingArms && index !== runPose.dribbleHand) {
      const pump = reachAtPhase * intensity
      const arm = actor.arms[index]
      arm.rotation.x += z * pump * (defending ? 0.28 : 0.72 + 0.24 * sprint)
      arm.rotation.z -= x * pump * (defending ? 0.22 : 0.34)
      actor.elbows[index].rotation.x -= (0.27 + 0.21 * Math.abs(pump)) * intensity
    }
  }
}
