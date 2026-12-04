import { Vector3 } from "three"
import { createParticles, shockwave } from "./engine/particles.js"

export function createSprintEffects(engine, max = 100) {
  const sparks = createParticles(engine, { max, gravity: -3 })
  const direction = new Vector3()
  const origin = new Vector3()
  const ground = new Vector3()
  let tracks = new WeakMap()

  return {
    reset() { tracks = new WeakMap() },
    update(actor, active, dt, snapped = false) {
      const position = actor.root.position
      let track = tracks.get(actor)
      if (!track || snapped) {
        track = { previous: position.clone(), active: false, particles: 0 }
        tracks.set(actor, track)
      }
      if (active) {
        direction.subVectors(track.previous, position).setY(0)
        if (direction.lengthSq() < 0.00001) {
          const yaw = actor.root.rotation.y
          direction.set(-Math.sin(yaw), 0, -Math.cos(yaw))
        }
        direction.normalize()
        origin.copy(position).setY(0.11).addScaledVector(direction, 0.18)
        if (!track.active) {
          shockwave(engine, ground.copy(origin).setY(0.02), {
            from: 0.22, to: 0.92, thickness: 0.11, color: "#89e6ff", duration: 0.23,
          })
          sparks.burst(origin, { count: 18, color: "#c5f4ff", direction,
            speed: 4.8, spread: 1.15, size: 0.13, lifetime: 0.25 })
        }
        track.particles += 82 * dt
        const count = Math.floor(track.particles)
        track.particles -= count
        if (count) sparks.burst(origin, { count, color: "#72d9ff", direction,
          speed: 3.8, spread: 0.62, size: 0.11, lifetime: 0.22 })
      } else track.particles = 0
      track.previous.copy(position)
      track.active = active
    },
  }
}
