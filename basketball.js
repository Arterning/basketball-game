import * as THREE from "three"
import { createBasketballMatch } from "./basketball-match.js"
import { createOnlineRooms } from "./basketball-online.js"
import { createEngine } from "./engine/engine.js"
import { createShake } from "./engine/animation.js"
import { createParticles, shockwave } from "./engine/particles.js"
import { createInput } from "./engine/input.js"
import { buildCourt, court, makeBall, makePlayer } from "./court.js"

const ui = Object.fromEntries(
  ["arena", "score", "robot-score", "possession", "clock", "accuracy", "callout", "meter", "needle",
    "shot-type", "dunk-hint", "menu", "menu-title", "summary", "difficulty", "start", "dash", "dash-key", "shoot", "between", "spin", "post", "first-person", "third-person", "opponent-label", "bot-settings", "home-actions", "room-panel", "room-code", "room-status", "room-form", "room-input", "create-room", "leave-room", "copy-room", "invite-controls", "invite-url", "invite-local-note", "rematch", "home"]
    .map((id) => [id, document.getElementById(id)])
)
const engine = createEngine({
  container: ui.arena, background: "#243743", fov: 48,
  cameraPosition: [2, 7.6, 12.8], lookAt: [0, 0.7, -2],
  fog: { near: 23, far: 52 },
})
const input = createInput({
  engine, actions: {
    jump: ["Space", "Pad0"],
    sprint: ["KeyL", "TouchDash"],
    between: ["KeyJ", "TouchBetween"],
    spin: ["KeyK", "TouchSpin"],
    post: ["KeyB", "TouchPost"],
    camera: ["KeyV"],
  },
})
const { net, dunkZone } = buildCourt(engine.scene)
const player = makePlayer(engine.scene, false)
const robot = makePlayer(engine.scene, true)
const ball = makeBall(engine.scene)

const rim = new THREE.Vector3(0, court.rimY, court.rimZ)
const opponent = makePlayer(engine.scene, false, { opponent: true })
opponent.root.visible = opponent.marker.visible = false
const clamp = THREE.MathUtils.clamp
const netPreviousBall = new THREE.Vector3()
const viewDirection = new THREE.Vector3(0, 0, -1)
const cameraGoal = new THREE.Vector3()
const look = new THREE.Vector3()
let firstPerson = false
let cameraChanged = true
const sparks = createParticles(engine, { max: 180, gravity: -9 })
const sprintSparks = createParticles(engine, { max: 100, gravity: -3 })
const sprintPrevious = new THREE.Vector3()
const sprintOrigin = new THREE.Vector3()
const sprintTrailDirection = new THREE.Vector3()
let sprintActor = null
let wasSprinting = false
const impactLight = new THREE.PointLight("#ff8a30", 0, 5)
impactLight.position.copy(rim)
engine.add(impactLight)
const shakeOffset = new THREE.Object3D()
const dunkShake = createShake(shakeOffset, { decay: 13, frequency: 44 })
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")

function playDunkImpact() {
  sparks.burst(rim, { count: 70, color: "#ff9a28", speed: 7, size: 0.15, lifetime: 0.54 })
  sparks.burst(rim, { count: 36, color: "#fff1be", speed: 5, size: 0.11, lifetime: 0.39 })
  shockwave(engine, rim, { color: "#ffad53", from: 0.30, to: 2.5, duration: 0.40, thickness: 0.09 })
  impactLight.intensity = 24
  if (!reducedMotion.matches) dunkShake.add(firstPerson ? 0.04 : 0.13)
}


function updateSprintEffect(actor, active, dt, snapped) {
  const position = actor.root.position
  if (actor !== sprintActor || snapped) {
    sprintActor = actor
    sprintPrevious.copy(position)
    wasSprinting = false
  }
  if (active) {
    sprintTrailDirection.subVectors(sprintPrevious, position).setY(0)
    if (sprintTrailDirection.lengthSq() < 0.00001) {
      sprintTrailDirection.set(-Math.sin(actor.root.rotation.y), 0, -Math.cos(actor.root.rotation.y))
    }
    sprintTrailDirection.normalize()
    sprintOrigin.copy(position).setY(0.11).addScaledVector(sprintTrailDirection, 0.18)
    if (!wasSprinting) {
      shockwave(engine, sprintOrigin.clone().setY(0.02), {
        from: 0.22, to: 0.92, thickness: 0.11, color: "#89e6ff", duration: 0.23,
      })
      sprintSparks.burst(sprintOrigin, { count: 18, color: "#c5f4ff", direction: sprintTrailDirection,
        speed: 4.8, spread: 1.15, size: 0.13, lifetime: 0.25 })
    }
    sprintSparks.stream(sprintOrigin, dt, { rate: 82, color: "#72d9ff", direction: sprintTrailDirection,
      speed: 3.8, spread: 0.62, size: 0.11, lifetime: 0.22 })
  }
  sprintPrevious.copy(position)
  wasSprinting = active
}

const matchInput = Object.create(input)
matchInput.move = new THREE.Vector2()
const match = createBasketballMatch({ player, robot, ball, input: matchInput, onDunkImpact: playDunkImpact })
const cameraMove = new THREE.Vector2()
const immediateKeys = new Set(["Space", "KeyJ", "KeyK", "TouchBetween", "TouchSpin"])

function movementFor(defending) {
  if (!firstPerson || !defending) return input.move

  const { x, y } = input.move
  const target = (mode === "online" ? opponent : robot).root.position
  const position = player.root.position
  const dx = target.x - position.x
  const dz = target.z - position.z
  const distance = Math.hypot(dx, dz)
  const forwardX = distance > 0.45 ? dx / distance : viewDirection.x
  const forwardZ = distance > 0.45 ? dz / distance : viewDirection.z
  // The input stick's negative Y maps to the camera's forward direction.
  return cameraMove.set(-forwardZ * x - forwardX * y, forwardX * x - forwardZ * y)
}
let mode = "home"

for (const [button, code] of [[ui.dash, "TouchDash"], [ui.between, "TouchBetween"], [ui.spin, "TouchSpin"], [ui.post, "TouchPost"], [ui.shoot, "Space"]]) {
  button.addEventListener("pointerdown", (event) => {
    button.setPointerCapture(event.pointerId)
    input.press(code)
    if (mode === "online" && immediateKeys.has(code)) rooms.flushInput()
  })
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, () => {
      input.release(code)
      if (mode === "online" && immediateKeys.has(code)) rooms.flushInput()
    })
  }
}

function setCameraMode(useFirstPerson) {
  if (firstPerson === useFirstPerson) return
  firstPerson = useFirstPerson
  cameraChanged = true
  player.head.visible = !firstPerson
  player.marker.visible = !firstPerson
  engine.camera.fov = firstPerson ? 72 : 48
  engine.camera.near = firstPerson ? 0.06 : 0.1
  engine.camera.updateProjectionMatrix()
  ui["first-person"].setAttribute("aria-pressed", String(firstPerson))
  ui["third-person"].setAttribute("aria-pressed", String(!firstPerson))
}

function updateCamera(dt, defending, opponentView) {
  engine.camera.position.sub(shakeOffset.position)
  const position = player.root.position
  const portrait = engine.camera.aspect < 0.85
  if (firstPerson) {
    const target = defending ? opponentView.root.position : rim
    cameraGoal.set(target.x - position.x, 0, target.z - position.z)
    const distance = cameraGoal.length()
    // Keep the aim stable through spin moves and when standing under the hoop.
    if (distance > 0.45) viewDirection.copy(cameraGoal).divideScalar(distance)
    cameraGoal.copy(position).addScaledVector(viewDirection, 0.18)
    const eyeHeight = position.y + 1.63 + player.rig.position.y * 0.80
    cameraGoal.y = cameraChanged ? eyeHeight
      : THREE.MathUtils.lerp(engine.camera.position.y, eyeHeight, 1 - Math.exp(-16 * dt))
    engine.camera.position.copy(cameraGoal)
    look.copy(cameraGoal).addScaledVector(viewDirection, 3)
    const aimHeight = defending ? opponentView.root.position.y + 1.30 : rim.y
    const rimSlope = (aimHeight - cameraGoal.y) / Math.max(0.55, distance - 0.18)
    look.y += 3 * clamp(rimSlope * 0.72 - 0.24, -0.18, 1.9)
  } else {
    cameraGoal.set(1.95 + position.x * 0.41, portrait ? 8.5 : 6.9, position.z * 0.58 + (portrait ? 12.5 : 10.3))
    engine.camera.position.lerp(cameraGoal, cameraChanged ? 1 : 1 - Math.exp(-5 * dt))
    look.set(position.x * 0.42, 0.85, (position.z + rim.z) * 0.5)
  }
  engine.camera.lookAt(look)
  shakeOffset.position.set(0, 0, 0)
  dunkShake.update(dt)
  engine.camera.position.add(shakeOffset.position)
  cameraChanged = false
}

ui["first-person"].addEventListener("click", () => setCameraMode(true))
ui["third-person"].addEventListener("click", () => setCameraMode(false))

const homeSummary = ui.summary.textContent
const green = ui.meter.querySelector(".green")
const defenseCallouts = { "被封盖": "封盖成功！", "扣篮被封盖": "封盖成功！", "被抢断": "抢断成功！", "进球！": "对手进球" }
let frameInFlight = false

function showHome() {
  const address = new URL(location.href)
  if (address.searchParams.has("room")) {
    address.searchParams.delete("room")
    history.replaceState(null, "", address)
  }
  mode = "home"
  match.startMatch(ui.difficulty.value)
  ui.menu.hidden = false
  ui.home.hidden = true
  ui["home-actions"].hidden = false
  ui["room-panel"].hidden = true
  ui["menu-title"].textContent = "选择游戏模式"
  ui.summary.textContent = homeSummary
  ui.start.textContent = "机器人对战"
  ui.callout.textContent = ""
  ui.meter.hidden = true
  ui["opponent-label"].textContent = "对手"
  robot.root.visible = robot.marker.visible = true
  opponent.root.visible = opponent.marker.visible = false
  document.body.classList.remove("online", "defending")
  frameInFlight = false
  sprintActor = null
  applyHud(match.state(), false, 0)
}

function roomChanged({ status, reason, code, rematchReady }) {
  ui.menu.hidden = status === "playing"
  ui["home-actions"].hidden = true
  ui["room-panel"].hidden = status === "playing"
  ui.home.hidden = status !== "playing"
  ui["menu-title"].textContent = "双人房间"
  ui.summary.textContent = ""
  ui["room-code"].textContent = code ?? ""
  ui["room-code"].hidden = !code
  ui["invite-controls"].hidden = !code
  if (code) {
    const url = new URL(location.pathname, location.origin)
    url.searchParams.set("room", code)
    ui["invite-url"].value = url.href
    ui["invite-local-note"].hidden = !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  }
  ui.rematch.hidden = status !== "finished"
  ui.rematch.disabled = rematchReady
  ui.rematch.textContent = rematchReady ? "等待对手确认" : "再打一局"
  ui["room-status"].textContent = reason || ({
    connecting: "正在连接服务器…",
    waiting: "把邀请链接发给朋友，等待对方加入。",
    paused: "对手掉线，比赛已暂停，等待重连。",
    reconnecting: "连接已断开，正在重连…",
  })[status] || ""
}

const rooms = createOnlineRooms({ input, player, opponent, ball, movementFor, onChange: roomChanged })
// Transmit timed action edges immediately, even if WebGL is busy.
for (const type of ["keydown", "keyup"]) {
  window.addEventListener(type, (event) => {
    if (mode === "online" && immediateKeys.has(event.code) && !event.repeat) rooms.flushInput()
  })
}
engine.onLateUpdate(rooms.clearInputEdges)


function enterRoom(intent) {
  mode = "online"
  document.body.classList.add("online")
  ui["opponent-label"].textContent = "玩家"
  ui.callout.textContent = ""
  ui.meter.hidden = true
  robot.root.visible = robot.marker.visible = false
  opponent.root.visible = opponent.marker.visible = true
  frameInFlight = false
  sprintActor = null
  rooms.open(intent)
}

ui["create-room"].addEventListener("click", () => enterRoom({ type: "create" }))
ui["room-form"].addEventListener("submit", (event) => {
  event.preventDefault()
  ui["room-input"].blur()
  enterRoom({ type: "join", code: ui["room-input"].value.trim().toUpperCase() })
})
ui["invite-url"].addEventListener("click", () => ui["invite-url"].select())
ui["copy-room"].addEventListener("click", async () => {
  const field = ui["invite-url"]
  try {
    await navigator.clipboard.writeText(field.value)
    ui["room-status"].textContent = "邀请链接已复制。"
  } catch {
    field.focus()
    field.select()
    ui["room-status"].textContent = "已选中邀请链接，请手动复制。"
  }
})
ui["leave-room"].addEventListener("click", () => { rooms.leave(); showHome() })
ui.home.addEventListener("click", () => { rooms.leave(); showHome() })
ui.rematch.addEventListener("click", () => rooms.rematch())

function startBot() {
  mode = "bot"
  ui.menu.hidden = true
  ui.home.hidden = false
  ui.start.blur()
  ui["opponent-label"].textContent = "机器人"
  frameInFlight = false
  sprintActor = null
  match.startMatch(ui.difficulty.value)
}

ui.start.addEventListener("click", startBot)

function applyHud(state, defending, seat) {
  ui.score.textContent = state.scores[seat]
  ui["robot-score"].textContent = state.scores[1 - seat]
  ui.possession.textContent = defending ? "防守" : "进攻"
  ui.clock.textContent = state.remaining.toFixed(1)
  ui.clock.classList.toggle("urgent", state.remaining < 4)
  const attempts = state.attempts[seat]
  ui.accuracy.textContent = attempts ? Math.round(100 * state.scores[seat] / attempts) + "%" : "—"
  ui.callout.textContent = mode === "online" && defending
    ? defenseCallouts[state.callout] ?? state.callout : state.callout
  document.body.classList.toggle("defending", defending)
  const dunkReady = !defending && state.dunkReady
  dunkZone.material.opacity = dunkReady ? 0.52 : 0.27
  ui["dunk-hint"].hidden = !dunkReady
  ui.shoot.textContent = defending ? "封盖" : dunkReady ? "扣篮" : "投篮"
  ui.between.textContent = defending ? "抢断" : "胯下"
  ui.post.setAttribute("aria-pressed", String(!defending && state.post))
  const sprinting = !defending && state.sprinting
  ui["dash-key"].classList.toggle("sprinting", sprinting)
  ui.dash.classList.toggle("sprinting", sprinting)
  const meter = defending ? null : state.meter
  ui.meter.hidden = !meter
  if (meter) {
    green.style.left = 100 * (meter.ideal - meter.width) + "%"
    green.style.width = 200 * meter.width + "%"
    ui.needle.style.left = 100 * meter.progress + "%"
    const shotType = meter.layup ? "上篮" : "跳投"
    ui["shot-type"].textContent = meter.contested ? shotType + " · 受干扰" : shotType
  }
}

engine.onUpdate((dt, elapsed) => {
  if (input.pressed("camera")) setCameraMode(!firstPerson)
  impactLight.intensity *= Math.exp(-12 * dt)
  if (mode === "home") {
    net.update(dt, netPreviousBall, null)
    updateCamera(dt, false, robot)
    return
  }
  netPreviousBall.copy(ball.position)
  let state
  let defending
  let seat = 0
  let snapped = false
  if (mode === "online") {
    const frame = rooms.frame(dt)
    if (!frame) {
      updateCamera(dt, false, opponent)
      return
    }
    state = frame.state
    defending = frame.defending
    seat = frame.seat
    snapped = frame.snapped
    if (frame.impact) playDunkImpact()
    if (state.winner !== null) {
      ui["menu-title"].textContent = state.winner === seat ? "你赢了！" : "对手获胜"
      ui.summary.textContent = "最终比分  " + state.scores[seat] + " : " + state.scores[1 - seat]
    }
  } else {
    if (input.pressed("restart")) startBot()
    matchInput.move.copy(movementFor(match.state().possession === "robot"))
    match.step(dt, elapsed)
    state = match.state()
    defending = state.possession === "robot"
    if (state.winner !== null && ui.menu.hidden) {
      ui.menu.hidden = false
      ui.home.hidden = true
      ui["menu-title"].textContent = state.winner === 0 ? "你赢了！" : "机器人获胜"
      ui.summary.textContent = "最终比分  " + state.scores.join(" : ")
      ui.start.textContent = "再打一局"
    }
  }

  const flying = state.phase === "flight" || state.phase === "dunk"
  net.update(dt, netPreviousBall, !snapped && (flying || frameInFlight) ? ball.position : null)
  frameInFlight = flying
  if (snapped) cameraChanged = true
  applyHud(state, defending, seat)
  ball.rotation.x += dt * (flying ? 8 : 2)
  const opponentView = mode === "online" ? opponent : robot
  updateSprintEffect(defending ? opponentView : player, state.sprinting, dt, snapped)
  updateCamera(dt, defending, opponentView)
})
engine.start()
const invitedRoom = new URLSearchParams(location.search).get("room")?.trim().toUpperCase()
if (invitedRoom) {
  if (/^[0-9A-F]{6}$/.test(invitedRoom)) {
    ui["room-input"].value = invitedRoom
    enterRoom({ type: "join", code: invitedRoom })
  } else {
    showHome()
    ui.summary.textContent = "邀请链接中的房间码无效，请检查链接后重试。"
  }
}
