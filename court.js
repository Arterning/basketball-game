import * as THREE from "three"
import { createBasketNet } from "./net.js"

export const court = { width: 14, length: 14, baseline: -7, rimZ: -5.65, rimY: 3.05, arc: 6.1, dunkRange: 1.55, dunkBackEdge: 0.14 }
const white = new THREE.MeshBasicMaterial({ color: "#fff2d8" })
const matte = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72 })

function mesh(parent, geometry, material, x, y, z) {
  const object = new THREE.Mesh(geometry, material)
  object.position.set(x, y, z)
  parent.add(object)
  return object
}

function box(parent, material, x, y, z, w, h, d) {
  return mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z)
}

function ring(parent, material, x, y, z, radius, width, start = 0, sweep = Math.PI * 2) {
  const geometry = new THREE.RingGeometry(radius - width / 2, radius + width / 2, 64, 1, start, sweep)
  mesh(parent, geometry, material, x, y, z).rotation.x = -Math.PI / 2
}

export function buildCourt(scene, { fullHalf = false, lighting = true } = {}) {
  const { width, length, baseline, rimZ, rimY, arc } = court
  const ground = box(scene, matte("#263c48"), 0, -0.22, 0, 80, 0.25, 80)
  ground.receiveShadow = true
  ground.visible = !fullHalf
  box(scene, matte("#183d47"), 0, -0.095, 0, 16.3, 0.16, length + (fullHalf ? 0 : 2.3))
  const boards = ["#bd8550", "#ce9760", "#d4a06b", "#c58d56", "#d8a269"].map(matte)
  const rows = 40
  for (let row = 0; row < rows; row++) {
    const depth = length / rows
    const offset = row % 2 ? 1 : 0
    for (let x = -7; x < 7;) {
      const end = Math.min(7, x === -7 ? x + 2 - offset : x + 2)
      box(scene, boards[(row * 7 + Math.round(x + 7) * 3) % boards.length],
        (x + end) / 2, -0.025, baseline + (row + 0.5) * depth,
        end - x - 0.012, 0.05, depth - 0.012).receiveShadow = true
      x = end
    }
  }
  const paint = matte("#327984")
  box(scene, paint, 0, 0.005, -4.35, 4.25, 0.01, 5.3).receiveShadow = true
  for (const side of [-1, 1]) {
    box(scene, white, side * 7, 0.018, 0, 0.055, 0.01, length)
    if (!fullHalf || side < 0) box(scene, white, 0, 0.018, (side === -1 ? baseline : baseline + length), width, 0.01, 0.055)
    box(scene, white, side * 2.125, 0.018, -4.35, 0.045, 0.01, 5.3)
    const depth = Math.sqrt(arc ** 2 - 5.96 ** 2) + rimZ
    box(scene, white, side * 5.96, 0.018, (baseline + depth) / 2, 0.052, 0.01, depth - baseline)
  }
  box(scene, white, 0, 0.018, -1.7, 4.25, 0.01, 0.045)
  const cornerAngle = Math.acos(5.96 / arc)
  ring(scene, white, 0, 0.018, rimZ, arc, 0.055, Math.PI + cornerAngle, Math.PI - cornerAngle * 2)
  ring(scene, white, 0, 0.018, -1.7, 1.72, 0.045, Math.PI, Math.PI)
  if (!fullHalf) ring(scene, white, 0, 0.018, 7, 1.55, 0.05, 0, Math.PI)

  const { dunkRange, dunkBackEdge } = court
  const edgeAngle = Math.asin(dunkBackEdge / dunkRange)
  const start = Math.PI - edgeAngle
  const sweep = Math.PI + 2 * edgeAngle
  const outline = new THREE.MeshBasicMaterial({ color: "#ffbd6e", toneMapped: false })
  const fill = new THREE.MeshBasicMaterial({
    color: "#ff9b42", transparent: true, opacity: 0.27, depthWrite: false,
  })
  const shape = new THREE.Shape()
  shape.absarc(0, 0, dunkRange, start, start + sweep)
  shape.closePath()
  const zone = mesh(scene, new THREE.ShapeGeometry(shape, 40), fill, 0, 0.014, rimZ)
  zone.rotation.x = -Math.PI / 2
  zone.name = "dunk-zone"
  ring(scene, outline, 0, 0.019, rimZ, dunkRange, 0.045, start, sweep)
  const edgeWidth = 2 * Math.sqrt(dunkRange ** 2 - dunkBackEdge ** 2)
  box(scene, outline, 0, 0.019, rimZ - dunkBackEdge, edgeWidth, 0.004, 0.045)

  const steel = matte("#35525e")
  box(scene, steel, 0, 1.81, -7.65, 0.22, 3.62, 0.22)
  box(scene, steel, 0, 3.51, -6.95, 0.14, 0.14, 1.45)
  box(scene, paint, 0, 0.62, -7.65, 0.43, 1.24, 0.43)
  box(scene, matte("#b1d2d5"), 0, 3.45, -6.06, 1.8, 1.05, 0.07)
  for (const sign of [-1, 1]) {
    box(scene, white, sign * 0.29, 3.26, -6.018, 0.035, 0.44, 0.012)
    box(scene, white, 0, 3.26 + sign * 0.22, -6.018, 0.61, 0.035, 0.012)
  }
  const orange = matte("#f04c20")
  box(scene, orange, 0, rimY, -5.94, 0.12, 0.04, 0.19)
  mesh(scene, new THREE.TorusGeometry(0.245, 0.025, 10, 40), orange, 0, rimY, rimZ).rotation.x = Math.PI / 2
  const net = createBasketNet(rimY, rimZ)
  scene.add(net.mesh)

  const seat = matte("#36515d")
  for (const side of [-1, 1]) {
    for (let step = 0; step < 4; step++) {
      box(scene, seat, side * (9.2 + step * 0.69), 0.04 + step * 0.26, -0.4, 0.69, 0.34 + step * 0.52, 13)
    }
  }
  if (!lighting) return { net, dunkZone: zone, paint }
  scene.add(new THREE.HemisphereLight("#e9f6ff", "#ab7351", 2.35))
  const sun = new THREE.DirectionalLight("#fff0d1", 2.4)
  sun.position.set(-6, 13, 7)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, far: 37 })
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.normalBias = 0.035
  scene.add(sun)
  return { net, dunkZone: zone, paint }
}

function joint(parent, x, y, z = 0, Joint = THREE.Group) {
  const object = new Joint()
  object.position.set(x, y, z)
  parent.add(object)
  return object
}

function oval(parent, material, x, y, z, width, height, depth) {
  const object = mesh(parent, new THREE.SphereGeometry(1, 20, 14), material, x, y, z)
  object.scale.set(width, height, depth)
  return object
}

function profile(parent, material, x, y, z, points, depth) {
  const geometry = new THREE.LatheGeometry(points.map(([radius, height]) => new THREE.Vector2(radius, height)), 24)
  const object = mesh(parent, geometry, material, x, y, z)
  object.scale.z = depth
  return object
}

const armMeshes = new Map()
const shoulderX = 0.249
const shoulderY = 1.357

function armGeometry(side) {
  if (armMeshes.has(side)) return armMeshes.get(side)
  // Height from shoulder, cross-section, center offsets, and joint weights.
  const rings = [
    [0.081, 0.002, 0.002, -0.070, 0, 0, 1, 0.02],
    [0.066, 0.044, 0.049, -0.046, 0, 0, 1, 0.14],
    [0.040, 0.068, 0.065, -0.026, 0, 0, 1, 0.32],
    [0.009, 0.075, 0.070, -0.009, 0, 0, 1, 0.59],
    [-0.030, 0.071, 0.067, 0, 0, 0, 1, 0.87],
    [-0.079, 0.064, 0.063, 0, 0, 0, 1, 1],
    [-0.135, 0.060, 0.059, 0, 0, 1, 2, 0],
    [-0.195, 0.049, 0.052, 0, 0, 1, 2, 0.12],
    [-0.240, 0.044, 0.047, 0, 0, 1, 2, 0.39],
    [-0.269, 0.044, 0.046, 0, 0, 1, 2, 0.65],
    [-0.308, 0.049, 0.050, 0, 0.002, 1, 2, 0.94],
    [-0.353, 0.051, 0.049, 0, 0.004, 2, 3, 0],
    [-0.420, 0.040, 0.040, 0, 0.007, 2, 3, 0.03],
    [-0.477, 0.028, 0.030, 0, 0.010, 2, 3, 0.24],
    [-0.503, 0.030, 0.029, 0, 0.011, 2, 3, 0.62],
    [-0.532, 0.041, 0.030, 0, 0.011, 2, 3, 0.97],
    [-0.567, 0.038, 0.025, 0, 0.011, 2, 3, 1],
    [-0.596, 0.023, 0.018, 0, 0.011, 2, 3, 1],
    [-0.606, 0.002, 0.002, 0, 0.011, 2, 3, 1],
  ]
  const slices = 12
  const positions = [], indices = [], joints = [], weights = []
  rings.forEach(([y, width, depth, inset, z, upperJoint, lowerJoint, blend], row) => {
    for (let slice = 0; slice < slices; slice++) {
      const angle = slice / slices * Math.PI * 2
      positions.push(side * (shoulderX + inset) + width * Math.cos(angle), shoulderY + y, z + depth * Math.sin(angle))
      joints.push(upperJoint, lowerJoint, 0, 0)
      weights.push(1 - blend, blend, 0, 0)
      if (row === rings.length - 1) continue
      const a = row * slices + slice
      const b = row * slices + (slice + 1) % slices
      indices.push(a, b, a + slices, b, b + slices, a + slices)
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4))
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const sleeve = 3 * slices * 6
  geometry.addGroup(0, sleeve, 0)
  geometry.addGroup(sleeve, indices.length - sleeve, 1)
  armMeshes.set(side, geometry)
  return geometry
}

function jerseyNumber(parent) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 128
  const context = canvas.getContext("2d")
  context.textAlign = "center"
  context.textBaseline = "middle"
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.4 })
  mesh(parent, new THREE.PlaneGeometry(0.24, 0.26), material, 0, 1.20, -0.164).rotation.y = Math.PI
  mesh(parent, new THREE.PlaneGeometry(0.19, 0.21), material, 0, 1.21, 0.166)
  return (number, { color = "#fff5db", wordmark = "" } = {}) => {
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = color
    if (wordmark) {
      context.font = "bold 20px sans-serif"
      context.fillText(wordmark, 64, 19, 120)
    }
    context.font = wordmark ? "bold 84px sans-serif" : "bold 95px sans-serif"
    context.fillText(number, 64, wordmark ? 78 : 66)
    map.needsUpdate = true
  }
}

const faceGeometry = new THREE.SphereGeometry(1, 14, 10)
const eyeWhite = matte("#fff6e9")
const iris = matte("#3c231b")
const pupil = matte("#171314")
const faceShade = matte("#58342c")
const lip = matte("#7a453a")
const bandFabric = matte("#fffdfa")

function faceOval(head, material, x, y, z, width, height, depth) {
  const feature = mesh(head, faceGeometry, material, x, y, z)
  feature.scale.set(width, height, depth)
  return feature
}

function addPlayerFace(head, skin, hair) {
  for (const side of [-1, 1]) {
    faceOval(head, skin, side * 0.113, 1.612, 0.012, 0.022, 0.043, 0.029)
    const eye = faceOval(head, eyeWhite, side * 0.043, 1.626, 0.118, 0.028, 0.016, 0.015)
    eye.rotation.y = side * 0.18
    faceOval(head, iris, side * 0.041, 1.625, 0.131, 0.011, 0.013, 0.006)
    faceOval(head, pupil, side * 0.041, 1.625, 0.136, 0.006, 0.009, 0.003)
    faceOval(head, eyeWhite, side * 0.041 - 0.003, 1.630, 0.138, 0.003, 0.003, 0.0016)
    const brow = faceOval(head, hair, side * 0.047, 1.649, 0.120, 0.027, 0.008, 0.010)
    brow.rotation.z = side * 0.10
  }
  faceOval(head, skin, 0, 1.612, 0.128, 0.018, 0.026, 0.018)
  faceOval(head, skin, 0, 1.594, 0.141, 0.023, 0.015, 0.020)
  for (const side of [-1, 1]) {
    faceOval(head, faceShade, side * 0.013, 1.586, 0.150, 0.005, 0.003, 0.004)
  }
  faceOval(head, lip, 0, 1.560, 0.127, 0.033, 0.013, 0.011)
  const mouth = faceOval(head, faceShade, 0, 1.562, 0.136, 0.028, 0.0045, 0.005)
  mouth.name = "player-mouth"
}

export function makePlayer(scene, robot, { opponent = false, decorate = true, teamJersey = false } = {}) {
  const root = new THREE.Group()
  const rig = joint(root, 0, 0)
  const waist = joint(rig, 0, 0.88)
  const torso = joint(waist, 0, -0.88)
  const uniform = matte("#17528e")
  const shorts = matte("#132d4a")
  const trim = matte("#94daed")
  const skin = matte(robot ? "#495861" : "#976044")
  const hair = matte("#231b1a")
  const shoes = matte(robot ? "#243039" : "#e8e9dd")
  const sole = matte("#c4c8bf")
  const tag = new THREE.MeshBasicMaterial({ color: "#75d7ff" })
  const jersey = [[0, 0], [0.20, 0], [0.211, 0.10], [0.235, 0.25], [0.263, 0.37],
    [0.268, 0.419], [0.262, 0.461], [0.247, 0.49], [0.205, 0.514], [0.105, 0.53], [0, 0.53]]
  profile(torso, uniform, 0, 0.88, 0, jersey, 0.61)
  profile(torso, trim, 0, 0.88, 0, [[0.202, 0], [0.205, 0.035]], 0.63)
  if (teamJersey) {
    profile(torso, trim, 0, 0.88, 0, [[0.251, 0.476], [0.248, 0.492], [0.105, 0.534], [0.101, 0.53]], 0.64)
  }
  const setNumber = decorate ? jerseyNumber(torso) : null
  oval(torso, skin, 0, 1.445, 0, 0.077, 0.11, 0.07)
  const head = joint(torso, 0, 0)
  oval(head, skin, 0, 1.625, 0, 0.122, 0.165, 0.126)
  oval(head, skin, 0, 1.546, 0.048, 0.095, 0.076, 0.087)
  const headband = profile(head, bandFabric, 0, 1.671, 0, [
    [0.117, -0.016], [0.124, -0.016], [0.128, -0.012],
    [0.126, 0.012], [0.122, 0.016], [0.114, 0.016],
  ], 1.05)
  headband.name = "player-headband"
  if (robot) {
    oval(head, hair, 0, 1.656, 0.075, 0.124, 0.052, 0.074)
    for (const side of [-1, 1]) oval(head, tag, side * 0.047, 1.658, 0.137, 0.027, 0.013, 0.009)
  } else {
    const cap = mesh(head, new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, 1.57), hair, 0, 1.665, -0.013)
    cap.scale.set(0.126, 0.127, 0.132)
    addPlayerFace(head, skin, hair)
  }

  const arms = [], elbows = [], legs = [], knees = [], feet = [], hands = []
  for (const side of [-1, 1]) {
    const arm = joint(torso, side * shoulderX, shoulderY, 0, THREE.Bone)
    const elbow = joint(arm, 0, -0.255, 0, THREE.Bone)
    const hand = joint(elbow, 0, -0.247, 0.011, THREE.Bone)
    if (decorate) {
      const upperBody = joint(torso, 0, 0, 0, THREE.Bone)
      const skinMesh = new THREE.SkinnedMesh(armGeometry(side), [uniform, skin])
      torso.add(skinMesh)
      root.updateMatrixWorld(true)
      skinMesh.bind(new THREE.Skeleton([upperBody, arm, elbow, hand]))
      skinMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(side * shoulderX, shoulderY, 0), 0.83)
      oval(hand, skin, -side * 0.033, -0.017, 0.016, 0.019, 0.037, 0.019)
    }

    const leg = joint(rig, side * 0.115, 0.90)
    profile(leg, shorts, 0, 0, 0, [[0.112, -0.34], [0.121, -0.29], [0.133, -0.04], [0.128, 0.025]], 0.92)
    oval(leg, skin, 0, -0.33, 0, 0.082, 0.13, 0.083)
    const knee = joint(leg, 0, -0.404)
    oval(knee, skin, 0, -0.139, 0, 0.070, 0.178, 0.077)
    oval(knee, trim, 0, -0.348, 0, 0.062, 0.087, 0.067)
    const foot = joint(knee, 0, -0.414)
    oval(foot, sole, 0, -0.045, 0.060, 0.090, 0.025, 0.159)
    oval(foot, shoes, 0, -0.015, 0.061, 0.086, 0.054, 0.148)
    oval(foot, shoes, 0, 0.013, 0.002, 0.074, 0.074, 0.095)
    for (let lace = 0; lace < 3; lace++) {
      oval(foot, trim, 0, 0.041 - lace * 0.004, 0.059 + lace * 0.026, 0.056, 0.005, 0.008)
    }
    arms.push(arm)
    elbows.push(elbow)
    hands.push(hand)
    legs.push(leg)
    knees.push(knee)
    feet.push(foot)
  }
  root.traverse((object) => { if (object.isMesh) object.castShadow = true })
  const marker = new THREE.Group()
  ring(marker, tag, 0, 0.033, 0, 0.48, 0.046)
  scene.add(root, marker)
  function setTeam(away) {
    uniform.color.set(away ? "#b63a25" : "#17528e")
    shorts.color.set(away ? "#702317" : "#132d4a")
    trim.color.set(away ? "#ffbe63" : "#94daed")
    tag.color.set(away ? "#fa9865" : "#75d7ff")
    setNumber?.(away ? "02" : "11")
  }
  function setUniform({ base, edging, numbers, wordmark, number }) {
    uniform.color.set(base)
    shorts.color.set(base)
    trim.color.set(edging)
    tag.color.set(edging)
    setNumber?.(number, { color: numbers, wordmark })
  }
  setTeam(robot || opponent)
  return { root, rig, waist, torso, head, marker, arms, elbows, legs, knees, feet, hands, setTeam, setUniform }
}

export function makeBall(scene) {
  const ball = new THREE.Group()
  mesh(ball, new THREE.SphereGeometry(0.12, 20, 14), matte("#f28526"), 0, 0, 0).castShadow = true
  const seam = matte("#412110")
  for (let i = 0; i < 3; i++) {
    const band = mesh(ball, new THREE.TorusGeometry(0.119, 0.003, 5, 36), seam, 0, 0, 0)
    band.rotation.set(i === 1 ? Math.PI / 2 : 0, i === 2 ? Math.PI / 2 : 0, 0)
  }
  scene.add(ball)
  return ball
}
