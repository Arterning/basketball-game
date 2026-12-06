import { Object3D, Vector3 } from "three"
import { createShake } from "./engine/animation.js"
import { createParticles, shockwave } from "./engine/particles.js"
import { createAudio } from "./engine/sound.js"

export function createContactEffects(engine) {
  const audio = createAudio({ volume: 0.52 })
  const particles = createParticles(engine, { max: 112, gravity: -7 })
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
  const position = new Vector3()
  const offset = new Object3D()
  const shake = createShake(offset, { decay: 24, frequency: 60 })

  audio.define("bodyContact", ({ heavy, level }) => {
    audio.tone({ type: "sine", frequency: heavy ? 106 : 138, slide: -65, duration: heavy ? 0.19 : 0.12,
      attack: 0.003, gain: (heavy ? 0.68 : 0.45) * level })
    audio.tone({ type: "triangle", frequency: 210, slide: -84, duration: 0.075, gain: 0.22 * level })
    audio.noise({ frequency: heavy ? 2100 : 2850, sweep: -1500, duration: 0.065, gain: 0.46 * level })
  })

  return {
    impact(event, { level = 1, shakeScale = 1 } = {}) {
      position.fromArray(event.position)
      const heavy = event.fallen
      if (level > 0.05) audio.play("bodyContact", { heavy, level, vary: 0.08 })
      particles.burst(position, { count: heavy ? 28 : 14, color: "#ffb55d", speed: heavy ? 6.3 : 4.1,
        size: heavy ? 0.11 : 0.08, lifetime: 0.23 })
      particles.burst(position, { count: heavy ? 12 : 5, color: "#fff6db", speed: 3.1, size: 0.14, lifetime: 0.12 })
      shockwave(engine, position, { color: "#ffce88", from: 0.14, to: heavy ? 1.42 : 0.82,
        duration: heavy ? 0.23 : 0.16, thickness: 0.16, vertical: true })
      if (!reducedMotion.matches && shakeScale > 0) shake.add((heavy ? 0.21 : 0.10) * shakeScale)
    },
    removeCameraShake(camera) { camera.position.sub(offset.position) },
    shakeCamera(camera, dt) {
      offset.position.set(0, 0, 0)
      shake.update(dt)
      camera.position.add(offset.position)
    },
  }
}
