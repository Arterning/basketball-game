import { Object3D, PointLight } from "three"
import { createShake } from "./engine/animation.js"
import { createParticles, shockwave } from "./engine/particles.js"

export function createDunkEffects(engine) {
  const sparks = createParticles(engine, { max: 180, gravity: -9 })
  const light = new PointLight("#ff8a30", 0, 5)
  engine.add(light)
  const offset = new Object3D()
  const shake = createShake(offset, { decay: 13, frequency: 44 })
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")

  engine.onUpdate((dt) => { light.intensity *= Math.exp(-12 * dt) })

  return {
    impact(rim, strength = 0.13) {
      sparks.burst(rim, { count: 70, color: "#ff9a28", speed: 7, size: 0.15, lifetime: 0.54 })
      sparks.burst(rim, { count: 36, color: "#fff1be", speed: 5, size: 0.11, lifetime: 0.39 })
      shockwave(engine, rim, { color: "#ffad53", from: 0.30, to: 2.5, duration: 0.40, thickness: 0.09 })
      light.position.copy(rim)
      light.intensity = 24
      if (!reducedMotion.matches) shake.add(strength)
    },
    removeCameraShake(camera) { camera.position.sub(offset.position) },
    shakeCamera(camera, dt) {
      offset.position.set(0, 0, 0)
      shake.update(dt)
      camera.position.add(offset.position)
    },
  }
}
