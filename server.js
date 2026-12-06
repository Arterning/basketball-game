import { createServer } from "node:http"
import { randomBytes, randomInt } from "node:crypto"
import { readFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { Group, Vector2 } from "three"
import { WebSocketServer, WebSocket } from "ws"
import { courtThemes } from "./basketball-court-themes.js"
import { createFullcourtRooms } from "./basketball-fullcourt-rooms.js"
import { createBasketballMatch } from "./basketball-match.js"
import { actions, heldDribbleActions, packPose, poseNodes } from "./basketball-wire.js"
import { makeBall, makePlayer } from "./court.js"

const root = fileURLToPath(new URL(".", import.meta.url))
const vendor = resolve(root, "node_modules/three")
const staticFiles = new Set(["index.html", "halfcourt.html", "style.css", "report.js", "basketball.js", "court.js",
  "net.js", "basketball-gait.js", "basketball-shot-pose.js", "basketball-dribble.js", "basketball-dunk-effects.js", "basketball-sprint-effects.js", "basketball-match.js", "basketball-online.js", "basketball-wire.js", "welcome.js",
  "fullcourt.html", "basketball-court-themes.js", "basketball-fullcourt-client.js", "basketball-fullcourt-scene.js", "basketball-crowd.js",
  "basketball-fullcourt.js", "basketball-team-ai.js", "basketball-dunk-pose.js", "basketball-contact.js", "basketball-contact-effects.js", "assets/music1.mp4"])
for (const { logo } of Object.values(courtThemes)) {
  if (logo) staticFiles.add(logo.slice(2))
}
const mime = { html: "text/html", css: "text/css", js: "text/javascript", svg: "image/svg+xml", mp4: "video/mp4" }
const rooms = new Map()
const stepTime = 1 / 60
const reconnectTime = 20_000
const idleTime = 10 * 60_000

const server = createServer(async (request, response) => {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end()
      return
    }
    let path = new URL(request.url, "http://localhost").pathname.slice(1)
    if (!path) path = "index.html"
    if (path === "favicon.ico") {
      response.writeHead(204).end()
      return
    }
    let file
    if (staticFiles.has(path) || /^engine\/[a-z]+\.js$/.test(path)) {
      file = resolve(root, path)
    } else if (/^vendor\/three\/(build|examples\/jsm)\/[\w./-]+\.js$/.test(path)) {
      const candidate = resolve(vendor, path.slice("vendor/three/".length))
      if (candidate.startsWith(vendor + sep)) file = candidate
    }
    if (!file) {
      response.writeHead(404).end("Not found")
      return
    }
    let contents = await readFile(file)
    if (path.endsWith(".html")) {
      contents = contents.toString().replaceAll(
        "https://cdn.jsdelivr.net/npm/three@0.185.1/", "/vendor/three/"
      )
    }
    response.writeHead(200, {
      "Content-Type": (mime[path.split(".").pop()] ?? "application/octet-stream") + "; charset=utf-8",
      "Cache-Control": "no-cache",
    }).end(request.method === "HEAD" ? undefined : contents)
  } catch {
    response.writeHead(404).end("Not found")
  }
})
const sockets = new WebSocketServer({ server, path: "/rooms", maxPayload: 1024 })

function send(socket, message) {
  if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 96_000) {
    socket.send(JSON.stringify(message))
  }
}

const fullcourtRooms = createFullcourtRooms(send, (code) => rooms.has(code))

function broadcast(room, message) {
  for (const seat of room.seats) send(seat?.socket, message)
}

function newControls() {
  const pressed = new Set()
  const released = new Set()
  let holding = false
  let holdingDribble = 0
  return {
    move: new Vector2(),
    pressed: (key) => pressed.has(key),
    released: (key) => released.has(key),
    down(key) {
      if (key === "jump") return holding
      const index = heldDribbleActions.indexOf(key)
      return index >= 0 && Boolean(holdingDribble & (1 << index))
    },
    endFrame() { pressed.clear(); released.clear() },
    reset() { this.endFrame(); this.move.set(0, 0); holding = false; holdingDribble = 0 },
    receive(message) {
      const { x, z, held, taps, up, heldDribble = 0 } = message
      if (!Number.isFinite(x) || !Number.isFinite(z) || typeof held !== "boolean" ||
          !Number.isInteger(taps) || taps < 0 || taps >= 2 ** actions.length || typeof up !== "boolean" ||
          !Number.isInteger(heldDribble) || heldDribble < 0 || heldDribble >= 2 ** heldDribbleActions.length) return
      this.move.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, z))).clampLength(0, 1)
      for (const [index, action] of actions.entries()) {
        if (taps & (1 << index)) pressed.add(action)
      }
      if (up || (holding && !held)) released.add("jump")
      holding = held
      holdingDribble = heldDribble
    },
  }
}

function codeForRoom() {
  let code
  do code = randomBytes(3).toString("hex").toUpperCase()
  while (rooms.has(code) || fullcourtRooms.has(code))
  return code
}

function createRoom() {
  const scene = new Group()
  const player = makePlayer(scene, false, { decorate: false })
  const robot = makePlayer(scene, false, { decorate: false })
  const ball = makeBall(scene)
  const controls = [newControls(), newControls()]
  const room = {
    code: codeForRoom(), seats: [null, null], controls, ball, actors: [player, robot],
    nodes: [poseNodes(player), poseNodes(robot)], elapsed: 0, tick: 0, effect: 0,
    matchId: 0, status: "waiting", activity: Date.now(),
  }
  room.match = createBasketballMatch({
    player, robot, ball, humanInputs: controls, onDunkImpact: () => room.effect++,
  })
  rooms.set(room.code, room)
  return room
}

function sendSnapshot(room) {
  broadcast(room, {
    type: "snapshot", status: room.status, matchId: room.matchId, effect: room.effect,
    state: room.match.state(), ball: room.ball.position.toArray(),
    poses: room.actors.map((actor, index) => packPose(actor, room.nodes[index])),
  })
}

function startRoom(room) {
  room.status = "playing"
  room.activity = Date.now()
  room.matchId++
  room.elapsed = room.effect = 0
  for (const seat of room.seats) {
    seat.ready = false
    seat.lastInput = 0
  }
  room.controls.forEach((control) => control.reset())
  room.match.startMatch("normal", randomInt(2))
  sendSnapshot(room)
}

function attach(room, index, socket) {
  const seat = room.seats[index] ?? { token: randomBytes(24).toString("hex"), ready: false }
  Object.assign(seat, { socket, disconnectedAt: 0, lastInput: 0 })
  room.seats[index] = seat
  room.activity = Date.now()
  socket.room = room
  socket.seat = index
  send(socket, { type: "room", code: room.code, seat: index, token: seat.token })
  if (room.status === "waiting" && room.seats.every((player) => player?.socket)) {
    startRoom(room)
  } else if (room.status === "paused" && room.seats.every((player) => player?.socket)) {
    room.status = room.match.state().winner === null ? "playing" : "finished"
    sendSnapshot(room)
  } else {
    sendSnapshot(room)
  }
}

function endRoom(room, reason) {
  rooms.delete(room.code)
  for (const seat of room.seats) {
    if (!seat?.socket) continue
    send(seat.socket, { type: "ended", reason })
    seat.socket.room = null
    seat.socket.close(1000)
  }
}

sockets.on("connection", (socket) => {
  socket.alive = true
  socket.on("pong", () => { socket.alive = true })
  socket.on("error", () => socket.terminate())
  socket.on("message", (payload, binary) => {
    const now = Date.now()
    if (binary) return
    if (!socket.rateStart || now - socket.rateStart >= 1000) {
      socket.rateStart = now
      socket.messages = 0
    }
    if (++socket.messages > 240) return
    let message
    try { message = JSON.parse(payload.toString()) } catch { return }
    if (!message || typeof message !== "object") return
    if (fullcourtRooms.handle(socket, message, now)) return
    const room = socket.room
    if (room) {
      if (message.type === "input" && room.status === "playing") {
        room.seats[socket.seat].lastInput = now
        room.controls[socket.seat].receive(message)
      } else if (message.type === "rematch" && room.status === "finished") {
        room.seats[socket.seat].ready = true
        if (room.seats.every((seat) => seat.ready && seat.socket)) startRoom(room)
      } else if (message.type === "leave") {
        endRoom(room, "玩家已退出房间")
      }
      return
    }
    if (message.type === "create") {
      if (rooms.size >= 128) send(socket, { type: "error", reason: "房间已满，请稍后重试" })
      else attach(createRoom(), 0, socket)
      return
    }
    if (message.type !== "join" && message.type !== "resume") return
    const roomCode = typeof message.code === "string" ? message.code.trim().toUpperCase() : ""
    const target = rooms.get(roomCode)
    const index = !target ? -1 : message.type === "resume"
      ? target.seats.findIndex((seat) => seat?.token === message.token && !seat.socket &&
          (!seat.disconnectedAt || now - seat.disconnectedAt < reconnectTime))
      : target.status === "waiting" && target.seats[0]?.socket && !target.seats[1] ? 1 : -1
    if (index < 0) send(socket, { type: "error", reason: "房间不存在、已满或已结束" })
    else attach(target, index, socket)
  })
  socket.on("close", () => {
    fullcourtRooms.detach(socket)
    const room = socket.room
    if (!room || room.seats[socket.seat].socket !== socket) return
    const seat = room.seats[socket.seat]
    seat.socket = null
    seat.disconnectedAt = Date.now()
    room.activity = seat.disconnectedAt
    room.controls[socket.seat].reset()
    if (room.status !== "waiting") room.status = "paused"
    sendSnapshot(room)
  })
})

setInterval(() => {
  const now = Date.now()
  fullcourtRooms.step(stepTime, now)
  for (const room of rooms.values()) {
    const timedOut = room.seats.some((seat) => seat?.disconnectedAt && now - seat.disconnectedAt >= reconnectTime)
    if (timedOut || (room.status !== "playing" && now - room.activity >= idleTime)) {
      endRoom(room, timedOut ? "对手离线超时，房间已结束" : "房间已超时")
    } else if (room.status === "playing") {
      for (const [index, seat] of room.seats.entries()) {
        if (now - seat.lastInput > 350) room.controls[index].reset()
      }
      const previous = room.match.state()
      room.match.step(stepTime, room.elapsed += stepTime)
      const current = room.match.state()
      for (const controls of room.controls) controls.endFrame()
      if (previous.round !== current.round) room.controls.forEach((control) => control.reset())
      if (current.winner !== null) {
        room.status = "finished"
        room.activity = now
      }
      if (++room.tick % 2 === 0 || room.status === "finished" || previous.round !== current.round) sendSnapshot(room)
    }
  }
}, 1000 * stepTime).unref()

setInterval(() => {
  for (const socket of sockets.clients) {
    if (!socket.alive) socket.terminate()
    else {
      socket.alive = false
      socket.ping()
    }
  }
}, 10_000).unref()

const port = Number(process.env.PORT ?? 8001)
const host = process.env.HOST ?? "0.0.0.0"
server.listen(port, host, () => console.log("篮球游戏：http://127.0.0.1:" + server.address().port + "/"))
