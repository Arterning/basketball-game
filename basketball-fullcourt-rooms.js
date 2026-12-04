import { openFullcourtRoomStorage } from "./basketball-room-storage.js"
import { courtThemes, isCourtTheme } from "./basketball-court-themes.js"
import { randomBytes } from "node:crypto"
import { Group, Vector3 } from "three"
import { createFullcourt, fullActions, fullHeldSkills } from "./basketball-fullcourt.js"
import { positions, teams } from "./basketball-team-ai.js"
import { makeBall, makePlayer } from "./court.js"
import { packPose, poseNodes } from "./basketball-wire.js"

export function createFullcourtRooms(send, codeInUse) {
  const rooms = new Map()
  const savedRooms = openFullcourtRoomStorage()
  const capacity = positions.length * teams.length
  const direction = new Vector3()
  const reconnectTime = 20_000

  function updateLobby(room) {
    for (const member of room.members.values()) {
      send(member.socket, { type: "lobby", code: room.code, status: room.status, theme: room.theme, lineup: room.lineup,
        host: room.host === member, slot: member.slot,
        roster: Array.from({ length: capacity }, (_, slot) => {
          const occupant = [...room.members.values()].find((entry) => entry.slot === slot)
          return occupant ? (occupant.socket ? "human" : "away") : "bot"
        }),
        canStart: room.members.size > 0 && [...room.members.values()].every((entry) => entry.slot >= 0 && entry.socket),
      })
    }
  }

  function freshControls() {
    return { x: 0, z: 0, taps: new Set(), direction: null, passDirection: null, contactDirection: null, held: false, up: false, heldSkills: 0 }
  }

  function attach(room, socket, member) {
    room.members.set(member.token, member)
    member.socket = socket
    member.offlineAt = 0
    member.lastInput = 0
    member.control = freshControls()
    socket.fullRoom = room
    socket.fullMember = member
    room.activity = Date.now()
    send(socket, { type: "membership", code: room.code, token: member.token, owner: member.token === room.ownerToken })
    updateLobby(room)
  }

  function activate(saved) {
    const { code, token: ownerToken, theme } = saved
    const lineup = Array.isArray(saved.lineup) && saved.lineup.length === 2 && saved.lineup.every(isCourtTheme)
      ? saved.lineup : ["default", "default"]
    const room = { code, ownerToken, members: new Map(), host: null, status: "lobby", theme, lineup,
      activity: Date.now(), tick: 0, matchId: 0 }
    rooms.set(code, room)
    return room
  }

  function save(socket, record) {
    try {
      savedRooms.save(record)
      return true
    } catch (error) {
      console.error("保存全场房间失败", error)
      send(socket, { type: "error", reason: "无法保存全场房间，请稍后重试" })
      return false
    }
  }

  function create(socket) {
    let code
    do code = randomBytes(3).toString("hex").toUpperCase()
    while (savedRooms.has(code) || codeInUse(code))
    const token = randomBytes(24).toString("hex")
    const saved = { code, token, theme: "default", slot: -1 }
    if (!save(socket, saved)) return
    const room = activate(saved)
    room.host = { token, slot: -1 }
    attach(room, socket, room.host)
  }

  function start(room) {
    if ([...room.members.values()].some((member) => member.slot < 0 || !member.socket)) return
    if (!room.match) {
      const scene = new Group()
      room.actors = Array.from({ length: capacity }, () => makePlayer(scene, false, { decorate: false }))
      room.nodes = room.actors.map(poseNodes)
      room.ball = makeBall(scene)
      room.match = createFullcourt(room.actors, room.ball)
    }
    for (const member of room.members.values()) {
      member.lastInput = 0
      member.control = freshControls()
    }
    room.match.start(room.lineup.map((theme, index) => courtThemes[theme].shortName ?? teams[index]))
    room.matchId++
    room.status = "playing"
    updateLobby(room)
  }

  function detach(socket, permanent = false) {
    const room = socket.fullRoom
    const member = socket.fullMember
    if (!room || member.socket !== socket) return
    socket.fullRoom = socket.fullMember = null
    member.socket = null
    member.offlineAt = room.activity = Date.now()
    if (permanent) room.members.delete(member.token)
    if (room.host === member) room.host = [...room.members.values()].find((entry) => entry.socket) ?? member
    if (!room.members.size) rooms.delete(room.code)
    else updateLobby(room)
  }

  function input(member, message, now) {
    const { x, z, taps, held, up, heldSkills = 0 } = message
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isInteger(taps) ||
        taps < 0 || taps >= 2 ** fullActions.length || typeof held !== "boolean" || typeof up !== "boolean" ||
        !Number.isInteger(heldSkills) || heldSkills < 0 || heldSkills >= 2 ** fullHeldSkills.length) return
    const control = member.control
    direction.set(x, 0, z).clampLength(0, 1)
    control.x = direction.x
    control.z = direction.z
    control.direction = direction.lengthSq() > 0.1 ? direction.clone().normalize() : null
    for (const [index, action] of fullActions.entries()) {
      if (!(taps & (1 << index))) continue
      control.taps.add(action)
      if (action === "contact") control.contactDirection = control.direction
    }
    if (taps & 1) control.passDirection = control.direction
    control.up ||= up || (control.held && !held)
    control.held = held
    control.heldSkills = heldSkills
    member.lastInput = now
  }

  function handle(socket, message, now) {
    if (socket.room || (!socket.fullRoom && message.mode !== "fullcourt")) return false
    const room = socket.fullRoom
    const member = socket.fullMember
    if (room) {
      if (message.type === "leave") detach(socket, true)
      else if (message.type === "input" && room.status === "playing") input(member, message, now)
      else if (message.type === "select" && room.status === "lobby") {
        const slot = message.slot
        if (!Number.isInteger(slot) || slot < 0 || slot >= capacity) return true
        if ([...room.members.values()].some((other) => other !== member && other.slot === slot)) {
          send(socket, { type: "notice", reason: "这个位置已被选中" })
        } else {
          if (member.token === room.ownerToken && !save(socket, { ...savedRooms.get(room.code), slot })) return true
          member.slot = slot
          room.activity = now
          updateLobby(room)
        }
      } else if (message.type === "team-theme" && room.status === "lobby" && room.host === member) {
        const { side, theme } = message
        if ((side !== 0 && side !== 1) || !isCourtTheme(theme)) return true
        const lineup = room.lineup.with(side, theme)
        if (!save(socket, { ...savedRooms.get(room.code), lineup })) return true
        room.lineup = lineup
        room.activity = now
        updateLobby(room)
      } else if (message.type === "court-theme" && room.status === "lobby" && room.host === member && isCourtTheme(message.theme)) {
        if (!save(socket, { ...savedRooms.get(room.code), theme: message.theme })) return true
        room.theme = message.theme
        room.activity = now
        updateLobby(room)
      } else if (message.type === "start" && room.status === "lobby" && room.host === member) start(room)
      else if (message.type === "rematch" && room.status === "finished" && room.host === member) {
        room.status = "lobby"
        room.activity = now
        updateLobby(room)
      }
      return true
    }

    if (message.type === "create" && rooms.size < 64) {
      create(socket)
      return true
    }
    const code = typeof message.code === "string" ? message.code.trim().toUpperCase() : ""
    const next = rooms.get(code)
    const saved = savedRooms.get(code)
    if (message.type === "reopen" && saved && saved.token === message.token) {
      if (!next && rooms.size >= 64) {
        send(socket, { type: "error", reason: "当前开放的房间已满，请稍后重试" })
        return true
      }
      const active = next ?? activate(saved)
      let owner = active.members.get(saved.token)
      if (!owner) {
        const occupied = [...active.members.values()].some((entry) => entry.slot === saved.slot)
        const slot = occupied ? -1 : saved.slot
        if (active.members.size >= capacity || (active.status === "playing" && slot < 0)) {
          send(socket, { type: "error", reason: "房间正在比赛或已满，请等本局结束再返回" })
          return true
        }
        owner = { token: saved.token, slot }
      }
      const oldConnection = owner.socket
      active.host = owner
      attach(active, socket, owner)
      if (oldConnection) {
        send(oldConnection, { type: "error", reason: "房主已在另一个页面打开此房间" })
        oldConnection.close(1000)
      }
      return true
    }
    if (message.type === "resume") {
      const previous = next?.members.get(message.token)
      if (previous && !previous.socket && now - previous.offlineAt < reconnectTime) {
        attach(next, socket, previous)
        if (!next.host.socket) { next.host = previous; updateLobby(next) }
        return true
      }
    } else if (message.type === "join" && next?.status === "lobby" && next.members.size < capacity) {
      attach(next, socket, { token: randomBytes(24).toString("hex"), slot: -1 })
      if (!next.host.socket) { next.host = socket.fullMember; updateLobby(next) }
      return true
    }
    const reason = message.type === "reopen" && (!saved || saved.token !== message.token) ? "已保存的房间无法恢复"
      : saved && !next ? "房间尚未开放，请等创建者打开房间"
      : "全场房间不存在、已满或已开赛"
    send(socket, { type: "error", reason })
    return true
  }

  function step(dt, now) {
    for (const room of rooms.values()) {
      for (const member of room.members.values()) {
        if (!member.socket && now - member.offlineAt >= reconnectTime) {
          room.members.delete(member.token)
          updateLobby(room)
        }
      }
      if (!room.members.size || (room.status !== "playing" && now - room.activity > 600_000)) {
        for (const member of room.members.values()) {
          send(member.socket, { type: "error", reason: "房间已超时" })
          member.socket?.close()
        }
        rooms.delete(room.code)
        continue
      }
      if (room.status !== "playing") continue
      const controls = Array(capacity)
      for (const member of room.members.values()) {
        if (!member.socket) continue
        const control = member.control
        if (now - member.lastInput > 350) {
          control.x = control.z = 0
          control.direction = null
          control.up ||= control.held
          control.held = false
          control.heldSkills = 0
          control.taps.clear()
        }
        controls[member.slot] = control
      }
      room.match.step(dt, controls)
      for (const control of controls) if (control) { control.taps.clear(); control.up = false }
      const state = room.match.state()
      if (++room.tick % 3 === 0 || state.winner !== null) {
        const snapshot = { type: "game", matchId: room.matchId, state,
          ball: room.ball.position.toArray(), poses: room.actors.map((actor, index) => packPose(actor, room.nodes[index]).map((value) => Math.round(value * 10000) / 10000)) }
        for (const member of room.members.values()) {
          send(member.socket, { ...snapshot, target: room.match.passTarget(member.slot, member.control.direction) })
        }
      }
      if (state.winner !== null) {
        room.status = "finished"
        room.activity = now
        updateLobby(room)
      }
    }
  }

  return { handle, detach, step, has: (code) => savedRooms.has(code) }
}
