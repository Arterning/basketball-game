import { MathUtils, Vector3 } from "three"

export const contactReach = 1.36
export const contactCooldown = 1.65
const fallAirTime = 0.29
const fallGroundTime = 0.53
const standTime = 0.44
export const fallDuration = fallAirTime + fallGroundTime + standTime
export const shoveDuration = 0.24
const fallAxis = new Vector3()

export function contactImpactAt(source, target, fallen, count) {
  const a = source.root.position
  const b = target.root.position
  return { count, fallen, position: [(a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 1.25, (a.z + b.z) * 0.5] }
}

export function knockbackSpeed(player) {
  return player.fallen
    ? player.fallSpeed * (1 - MathUtils.smoothstep(fallDuration - player.stagger, 0, fallAirTime + 0.12))
    : 9 * player.stagger / shoveDuration
}

export function applyContactPose(actor, player) {
  if (!player.stagger) return
  const yaw = actor.root.rotation.y
  const { x, z } = player.knockback
  let tilt
  if (player.fallen) {
    const age = fallDuration - player.stagger
    const air = MathUtils.clamp(age / fallAirTime, 0, 1)
    const rise = MathUtils.smoothstep(age, fallAirTime + fallGroundTime, fallDuration)
    tilt = Math.PI * 0.49 * MathUtils.smoothstep(air, 0, 1) * (1 - rise)
    actor.root.position.y = 0.34 * Math.sin(Math.PI * air) + 0.23 * Math.sin(tilt)
    const tuck = Math.sin(Math.PI * rise)
    for (const [index, arm] of actor.arms.entries()) {
      arm.rotation.set(-0.41 - 0.48 * tuck, 0, (index ? 1 : -1) * 0.54)
      actor.elbows[index].rotation.x = -0.38 - 0.41 * tuck
      actor.legs[index].rotation.x = -0.18 - 0.75 * tuck
      actor.knees[index].rotation.x = 0.33 + 1.10 * tuck
    }
  } else tilt = 0.26 * Math.sin(Math.PI * player.stagger / shoveDuration)
  const localX = x * Math.cos(yaw) - z * Math.sin(yaw)
  const localZ = x * Math.sin(yaw) + z * Math.cos(yaw)
  fallAxis.set(localZ, 0, -localX)
  if (fallAxis.lengthSq()) actor.rig.quaternion.setFromAxisAngle(fallAxis.normalize(), tilt)
}
