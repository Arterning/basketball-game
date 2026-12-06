import { createEngine } from "./engine/engine.js"
import { createInput } from "./engine/input.js"
import { fullActions, fullHeldSkills } from "./basketball-fullcourt.js"
import { courtThemes } from "./basketball-court-themes.js"
import { createFullcourtScene, fullcourtThirdPersonFov } from "./basketball-fullcourt-scene.js"
import { positions, teams, teamOf, roleFor } from "./basketball-team-ai.js"

const elements = Object.fromEntries([
  "arena", "menu", "camera-options", "first-person", "third-person", "full-status", "full-entry", "full-lobby", "full-create", "full-reopen", "full-join", "full-code",
  "full-invite", "full-court-theme", "full-home-team", "full-away-team", "home-team-name", "away-team-name", "full-copy", "full-roster", "full-start", "full-rematch", "full-exit",
  "blue-score", "red-score", "clock", "role", "play-state", "callout", "dunk-hint", "meter", "meter-label", "needle", "full-touch-steal", "full-touch-spin",
  "full-menu-music", "full-game-music",
].map((id) => [id, document.getElementById(id)]))
const score = document.querySelector(".scoreboard")
const green = elements.meter.querySelector(".green")
const musicPickers = [elements["full-menu-music"], elements["full-game-music"]]
const musicTracks = new Map([["music1", "./assets/music1.mp4"]])
const musicKey = "basketball.fullcourt.music"
const backgroundMusic = new Audio()
backgroundMusic.loop = true
backgroundMusic.volume = 0.35
backgroundMusic.preload = "none"
let musicChoice = "music1"
try {
  const saved = localStorage.getItem(musicKey)
  if (saved === "off" || musicTracks.has(saved)) musicChoice = saved
} catch {}

function playBackgroundMusic(event) {
  const track = musicTracks.get(musicChoice)
  if (!track || event?.target?.closest?.(".full-music-setting")) return
  if (backgroundMusic.getAttribute("src") !== track) backgroundMusic.src = track
  if (backgroundMusic.paused) backgroundMusic.play().catch(() => {})
}

for (const picker of musicPickers) {
  picker.value = musicChoice
  const stopGameInput = (event) => event.stopPropagation()
  picker.addEventListener("keydown", stopGameInput)
  picker.addEventListener("keyup", stopGameInput)
  picker.addEventListener("change", () => {
    musicChoice = picker.value
    for (const select of musicPickers) select.value = musicChoice
    try { localStorage.setItem(musicKey, musicChoice) } catch {}
    if (musicChoice === "off") backgroundMusic.pause()
    else playBackgroundMusic()
  })
}
document.addEventListener("pointerdown", playBackgroundMusic)
document.addEventListener("keydown", playBackgroundMusic)
const endpoint = new URL("/rooms", location.href)
endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:"
const engine = createEngine({
  container: elements.arena, background: "#243743", fov: fullcourtThirdPersonFov, shadows: false, maxPixelRatio: 1.5,
  cameraPosition: [9, 14, 16], lookAt: [0, 0, 0], fog: { near: 29, far: 68 },
})
const scene = createFullcourtScene(engine)
const input = createInput({
  engine, actions: { pass: ["KeyP", "TouchPass"], steal: ["KeyJ", "TouchSteal"], spin: ["KeyK", "TouchSpin"], contact: ["KeyB", "TouchContact"],
    camera: ["KeyV"], jump: ["Space", "TouchJump"], sprint: ["KeyL", "TouchSprint"] },
})
for (const action of ["Pass", "Steal", "Spin", "Jump", "Sprint", "Contact"]) {
  const button = document.getElementById("full-touch-" + action.toLowerCase())
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault()
    button.setPointerCapture(event.pointerId)
    input.press("Touch" + action)
  })
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(event, () => input.release("Touch" + action))
  }
}

let socket
let membership
let lobby
let snapshot
let retry
let deadline = 0
let lastSend = 0
let lastInput = ""
let firstPerson = false
let lastCall = ""
let callUntil = 0

const savedRoomKey = "basketball.fullcourt.ownedRooms"
let ownedRooms = []
try {
  const saved = JSON.parse(localStorage.getItem(savedRoomKey) ?? "[]")
  if (Array.isArray(saved)) ownedRooms = saved.filter((room) =>
    room && /^[0-9A-F]{6}$/.test(room.code) && /^[0-9a-f]{48}$/.test(room.token))
} catch {
  // Room selection also works when browser storage is unavailable.
}

function refreshReopenButton() {
  const previous = ownedRooms[0]
  const button = elements["full-reopen"]
  button.hidden = !previous
  if (previous) button.textContent = "继续使用房间 " + previous.code
}

function roomIntent(code) {
  const normalized = code.trim().toUpperCase()
  const saved = ownedRooms.find((room) => room.code === normalized)
  return saved ? { type: "reopen", ...saved } : { type: "join", code: normalized }
}

refreshReopenButton()

function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ ...message, mode: "fullcourt" }))
}

function setCameraMode(enabled) {
  firstPerson = enabled
  scene.setFirstPerson(enabled)
  elements["first-person"].setAttribute("aria-pressed", String(enabled))
  elements["third-person"].setAttribute("aria-pressed", String(!enabled))
}
elements["first-person"].addEventListener("click", () => setCameraMode(true))
elements["third-person"].addEventListener("click", () => setCameraMode(false))

const themePicker = elements["full-court-theme"]
for (const [name, { label }] of Object.entries(courtThemes)) themePicker.add(new Option(label, name))
themePicker.addEventListener("change", () => send({ type: "court-theme", theme: themePicker.value }))

const teamPickers = [elements["full-home-team"], elements["full-away-team"]]
const scoreLabels = [elements["home-team-name"], elements["away-team-name"]]
for (const [side, picker] of teamPickers.entries()) {
  picker.add(new Option(teams[side], "default"))
  for (const [name, team] of Object.entries(courtThemes)) {
    if (team.uniform) picker.add(new Option(team.label, name))
  }
  picker.addEventListener("change", () => send({ type: "team-theme", side, theme: picker.value }))
}

function lineupNames() {
  const names = teams.map((fallback, side) => courtThemes[lobby?.lineup?.[side]]?.shortName ?? fallback)
  return names[0] === names[1] ? [names[0] + "（主）", names[1] + "（客）"] : names
}

function renderLobby() {
  const playing = lobby.status === "playing"
  const waiting = lobby.status === "lobby"
  themePicker.value = lobby.theme
  themePicker.disabled = !waiting || !lobby.host
  scene.setTheme(lobby.theme)
  const lineup = lobby.lineup ?? ["default", "default"]
  scene.setTeams(lineup)
  const names = lineupNames()
  const columns = elements["full-roster"].querySelectorAll("h3")
  for (const [side, picker] of teamPickers.entries()) {
    picker.disabled = !waiting || !lobby.host
    picker.value = lineup[side]
    columns[side].textContent = scoreLabels[side].textContent = names[side]
  }
  elements.menu.hidden = playing
  score.hidden = elements["camera-options"].hidden = !playing
  elements["full-entry"].hidden = true
  elements["full-lobby"].hidden = false
  elements["full-exit"].hidden = false
  const start = elements["full-start"]
  start.hidden = !waiting
  start.disabled = !lobby.host || !lobby.canStart
  start.textContent = lobby.host ? "开始比赛" : "等待房主开赛"
  elements["full-rematch"].hidden = lobby.status !== "finished" || !lobby.host
  elements["full-invite"].value = location.href
  const status = elements["full-status"]
  if (waiting) {
    const identity = lobby.host ? "你是房主。" : ""
    const instruction = lobby.slot < 0 ? "请选择队伍和位置。标为「机器人」的位置均可选择。"
      : !lobby.canStart ? "正在等待其他玩家选位或重连。"
      : lobby.host ? "所有玩家已选位，可以开始比赛。" : "所有玩家已选位，等待房主点击开始比赛。"
    status.textContent = identity + instruction
  } else {
    status.textContent = lobby.status === "finished" && snapshot
      ? names[snapshot.state.winner] + "获胜 · " + snapshot.state.scores.join(" : ") : ""
  }
  const buttons = [...elements["full-roster"].querySelectorAll("button")]
  lobby.roster.forEach((occupant, slot) => {
    const button = buttons[slot]
    const selected = slot === lobby.slot
    button.disabled = !waiting || (occupant !== "bot" && !selected)
    button.setAttribute("aria-pressed", selected)
    button.title = occupant === "human" && !selected ? "这个位置已由其他玩家选择"
      : occupant === "away" ? "这个位置正在等待玩家重连"
      : "移动速度 " + Math.round(roleFor(slot).speed * 100) + "%（相对基础速度）"
    button.textContent = positions[slot % positions.length] + " · " + roleFor(slot).height + " cm" + (selected ? " · 你" : occupant === "human" ? " · 真人" : occupant === "away" ? " · 重连中" : " · 机器人")
  })
}

for (const [team, name] of teams.entries()) {
  const column = document.createElement("section")
  const title = document.createElement("h3")
  title.textContent = name
  column.append(title)
  for (const [role, position] of positions.entries()) {
    const button = document.createElement("button")
    button.type = "button"
    button.textContent = position
    button.addEventListener("click", () => send({ type: "select", slot: team * positions.length + role }))
    column.append(button)
  }
  elements["full-roster"].append(column)
}

function reset(reason) {
  clearTimeout(retry)
  const connection = socket
  socket = membership = lobby = snapshot = null
  connection?.close()
  deadline = 0
  scene.setTheme("default")
  elements.menu.hidden = false
  score.hidden = elements["camera-options"].hidden = elements.meter.hidden = elements["dunk-hint"].hidden = true
  elements["full-entry"].hidden = false
  elements["full-lobby"].hidden = elements["full-exit"].hidden = true
  elements["full-create"].disabled = false
  elements["full-status"].textContent = reason
  elements.callout.textContent = ""
  const url = new URL(location.href)
  url.searchParams.delete("room")
  history.replaceState(null, "", url)
}

function connect(intent) {
  const previous = socket
  const connection = new WebSocket(endpoint)
  socket = connection
  previous?.close()
  connection.addEventListener("open", () => { if (connection === socket) send(intent) })
  connection.addEventListener("message", ({ data }) => {
    if (connection !== socket) return
    const message = JSON.parse(data)
    if (message.type === "membership") {
      membership = message
      if (message.owner) {
        const { code, token } = message
        ownedRooms = [{ code, token }, ...ownedRooms.filter((room) => room.code !== code)]
        try { localStorage.setItem(savedRoomKey, JSON.stringify(ownedRooms)) } catch {}
        refreshReopenButton()
      }
      deadline = 0
      lastInput = ""
      const url = new URL(location.href)
      url.searchParams.set("room", message.code)
      history.replaceState(null, "", url)
    } else if (message.type === "lobby") {
      lobby = message
      renderLobby()
    } else if (message.type === "game") {
      snapshot = message
    } else if (message.type === "notice") {
      elements["full-status"].textContent = message.reason
    } else if (message.type === "error") {
      reset(message.reason)
    }
  })
  connection.addEventListener("close", () => {
    if (socket !== connection) return
    if (!membership) { reset("无法连接全场服务器，请用 npm start 启动游戏。"); return }
    elements.callout.textContent = "连接中断，正在重连"
    elements["full-status"].textContent = "连接中断，正在重连"
    deadline ||= performance.now() + 18_000
    retry = setTimeout(() => {
      if (performance.now() > deadline) reset("重连超时")
      else connect({ type: membership.owner ? "reopen" : "resume", code: membership.code, token: membership.token })
    }, 650)
  })
}

elements["full-reopen"].addEventListener("click", () => {
  if (ownedRooms[0]) connect(roomIntent(ownedRooms[0].code))
})
elements["full-create"].addEventListener("click", () => connect({ type: "create" }))
elements["full-join"].addEventListener("submit", (event) => {
  event.preventDefault()
  connect(roomIntent(elements["full-code"].value))
})
elements["full-copy"].addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(elements["full-invite"].value)
    elements["full-status"].textContent = "邀请链接已复制"
  } catch {
    elements["full-invite"].select()
    elements["full-status"].textContent = "链接已选中，可以手动复制"
  }
})
elements["full-start"].addEventListener("click", () => send({ type: "start" }))
elements["full-rematch"].addEventListener("click", () => send({ type: "rematch" }))
elements["full-exit"].addEventListener("click", () => { send({ type: "leave" }); reset("已离开房间") })

engine.onUpdate((dt) => {
  if (lobby?.status === "finished" && snapshot) scene.frame(snapshot, lobby.slot, dt, lobby.code)
  if (lobby?.status !== "playing" || !snapshot) {
    elements.meter.hidden = elements["dunk-hint"].hidden = true
    return
  }
  const { slot } = lobby
  const now = performance.now()
  if (input.pressed("camera")) setCameraMode(!firstPerson)
  scene.frame(snapshot, slot, dt, lobby.code)
  const movement = scene.movementFor(input.move)
  const x = Math.round(movement.x * 1000) / 1000
  const z = Math.round(movement.y * 1000) / 1000
  const held = input.down("jump")
  const up = input.released("jump")
  const taps = fullActions.reduce((mask, action, index) => mask | (input.pressed(action) ? 1 << index : 0), 0)
  const heldSkills = fullHeldSkills.reduce((mask, action, index) => mask | (input.down(action) ? 1 << index : 0), 0)
  const signature = [x, z, held, heldSkills].join()
  if (taps || up || signature !== lastInput || now - lastSend > 120) {
    send({ type: "input", x, z, held, up, taps, heldSkills })
    lastInput = signature
    lastSend = now
  }

  const { state } = snapshot
  elements["blue-score"].textContent = state.scores[0]
  elements["red-score"].textContent = state.scores[1]
  elements.clock.textContent = Math.max(0, state.remaining).toFixed(1)
  elements.role.textContent = lineupNames()[teamOf(slot)] + " · " + positions[slot % positions.length]
  elements["play-state"].textContent = state.inbounding ? "底线发球" : state.rebounding ? "空格抢篮板" : state.looseBall ? "争抢活球" : state.owner === slot ? (state.gathered ? "已收球 · 传球或投篮" : "持球")
    : state.attackingTeam === teamOf(slot) ? "跑位接应" : "防守"
  if (state.callout !== lastCall) { lastCall = state.callout; callUntil = now + 1000 }
  if (!deadline) elements.callout.textContent = now < callUntil ? lastCall : ""
  const holding = state.owner === slot
  const defense = teamOf(slot) !== state.attackingTeam
  elements["full-touch-steal"].textContent = defense ? "抢断" : "胯下"
  elements["full-touch-steal"].disabled = (!holding || state.gathered) && !defense
  elements["full-touch-spin"].textContent = defense ? "张手防守" : "转身"
  elements["full-touch-spin"].disabled = !defense && (!holding || state.gathered)
  const timing = state.dunkMeter ?? state.quickStopMeter ?? { ideal: 0.56, limit: 0.95, window: state.window }
  elements["dunk-hint"].hidden = !holding || !state.dunkReady || state.charge > 0
  elements.meter.hidden = !holding || state.charge <= 0
  elements["meter-label"].textContent = state.dunkMeter ? "扣篮时机 · 绿区松手" : state.quickStopMeter ? "急停跳投 · 绿区松手" : "投篮时机"
  green.style.left = (timing.ideal - timing.window) / timing.limit * 100 + "%"
  green.style.width = 2 * timing.window / timing.limit * 100 + "%"
  elements.needle.style.left = Math.min(1, state.charge / timing.limit) * 100 + "%"
})
const invitedRoom = new URL(location.href).searchParams.get("room")
if (invitedRoom) connect(roomIntent(invitedRoom))
engine.start()
