import * as THREE from "three"
import { createAudio } from "./engine/sound.js"

export function createCrowd(engine) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
  const audio = createAudio({ volume: 0.27 })
  const section = new THREE.Group()
  section.name = "spectator-stands"
  engine.add(section)
  const spectators = []
  const shirts = ["#c04e49", "#355c9e", "#ffc971", "#5d8c76", "#e1e4df", "#333946", "#9a698b"]
  const skin = ["#e6b083", "#a56c46", "#744828", "#ce8b60", "#f0c19d"]
  let seed = 173
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      for (let seat = 0; seat < 41; seat++) {
        if (seat === 20 || random() < 0.25) continue
        spectators.push({
          side, x: side * (9.2 + row * 0.69), y: 0.21 + row * 0.52,
          z: -12.8 + seat * 0.64 + (row % 2) * 0.18 + (random() - 0.5) * 0.16,
          size: 0.83 + random() * 0.24, phase: random() * Math.PI * 2,
          reaction: random() * 0.43, enthusiasm: 0.58 + random() * 0.42,
          shirt: shirts[Math.floor(random() * shirts.length)], skin: skin[Math.floor(random() * skin.length)],
        })
      }
    }
  }

  function instances(geometry, count, name) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.86 }), count)
    mesh.name = name
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    section.add(mesh)
    return mesh
  }
  const heads = instances(new THREE.IcosahedronGeometry(1, 1), spectators.length, "spectator-heads")
  const shirtsMesh = instances(new THREE.BoxGeometry(1, 1, 1), spectators.length, "spectator-shirts")
  const limbs = instances(new THREE.CylinderGeometry(1, 1, 1, 5), spectators.length * 4, "spectator-limbs")
  const color = new THREE.Color()
  for (const [i, fan] of spectators.entries()) {
    heads.setColorAt(i, color.set(fan.skin))
    shirtsMesh.setColorAt(i, color.set(fan.shirt))
    for (let limb = 0; limb < 4; limb++) limbs.setColorAt(i * 4 + limb, color.set(limb < 2 ? fan.skin : "#293546"))
  }

  const placement = new THREE.Object3D()
  const up = new THREE.Vector3(0, 1, 0)
  const end = new THREE.Vector3()
  const start = new THREE.Vector3()
  const direction = new THREE.Vector3()
  let clock = 0
  let celebration = -10
  let updateAfter = 0

  function ellipsoid(mesh, index, x, y, z, sx, sy, sz) {
    placement.position.set(x, y, z)
    placement.rotation.set(0, 0, 0)
    placement.scale.set(sx, sy, sz)
    placement.updateMatrix()
    mesh.setMatrixAt(index, placement.matrix)
  }

  function joint(index, sx, sy, sz, ex, ey, ez, width) {
    start.set(sx, sy, sz)
    end.set(ex, ey, ez)
    direction.subVectors(end, start)
    const length = direction.length()
    placement.position.copy(start).lerp(end, 0.5)
    placement.quaternion.setFromUnitVectors(up, direction.divideScalar(length))
    placement.scale.set(width, length, width)
    placement.updateMatrix()
    limbs.setMatrixAt(index, placement.matrix)
  }

  function draw() {
    spectators.forEach((fan, i) => {
      const age = clock - celebration - fan.reaction
      const reaction = reducedMotion.matches || age < 0 || age >= 2.2 ? 0 :
        THREE.MathUtils.smoothstep(age, 0, 0.22) * (1 - THREE.MathUtils.smoothstep(age, 1.22, 2.2)) * fan.enthusiasm
      const { x, y, z, size, side } = fan
      const bob = reducedMotion.matches ? 0 : Math.sin(clock * 1.9 + fan.phase) * 0.023
      const bounce = reaction * (0.39 + 0.10 * Math.sin(age * 12 + fan.phase))
      const torsoY = y + (0.35 + bounce + bob) * size
      ellipsoid(shirtsMesh, i, x, torsoY, z, 0.21 * size, 0.42 * size, 0.35 * size)
      ellipsoid(heads, i, x - side * 0.02, torsoY + 0.33 * size, z, 0.112 * size, 0.14 * size, 0.116 * size)
      for (const [index, handSide] of [-1, 1].entries()) {
        const armZ = z + handSide * 0.18 * size
        const wave = reaction * (0.12 + 0.07 * Math.sin(age * 16 + index + fan.phase))
        joint(i * 4 + index, x, torsoY + 0.13 * size, armZ,
          x - side * (0.24 - reaction * 0.16) * size, torsoY + (-0.11 + reaction * 0.59) * size,
          armZ + handSide * (0.05 + wave) * size, 0.047 * size)
        joint(i * 4 + index + 2, x, torsoY - 0.18 * size, z + handSide * 0.085 * size,
          x - side * (0.29 - reaction * 0.15) * size, y + 0.04 * size, z + handSide * 0.095 * size, 0.058 * size)
      }
    })
    for (const mesh of [heads, shirtsMesh, limbs]) mesh.instanceMatrix.needsUpdate = true
  }

  draw()
  engine.onUpdate((dt) => {
    clock += dt
    if (clock < updateAfter || reducedMotion.matches) return
    updateAfter = clock + 1 / 30
    draw()
  })

  return {
    scoreReaction() {
      celebration = clock
      audio.noise({ type: "bandpass", frequency: 2350, sweep: -1100, Q: 0.48, gain: 0.82, duration: 0.18 })
      audio.noise({ type: "bandpass", frequency: 950, sweep: -460, Q: 0.75, gain: 0.26, duration: 0.21, delay: 0.035 })
      audio.noise({ type: "bandpass", frequency: 490, sweep: 390, Q: 0.47, gain: 0.68, duration: 1.55, delay: 0.16 })
      audio.noise({ type: "bandpass", frequency: 1280, sweep: -430, Q: 0.75, gain: 0.34, duration: 1.16, delay: 0.24 })
      for (let i = 0; i < 24; i++) {
        audio.noise({ type: "bandpass", frequency: 1300 + Math.random() * 1450, Q: 0.55,
          duration: 0.055 + Math.random() * 0.052, delay: 0.24 + i * 0.054 + Math.random() * 0.075,
          gain: (0.22 + Math.random() * 0.12) * (1 - i / 33) })
      }
    },
  }
}
