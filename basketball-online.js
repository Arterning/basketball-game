import * as THREE from "three"
import { actions, heldDribbleActions, poseNodes } from "./basketball-wire.js"

export function createOnlineRooms({ input, player, opponent, ball, movementFor, onChange }) {
  let socket = null
  let retry = 0
  let membership = null
  let snapshot = null
  let status = "idle"
  let reason = ""
  let deadline = 0
  let lastSend = 0
  let lastInput = ""
  let sentTaps = 0
  let sentUp = false
  let rematchReady = false
  const endpoint = new URL("/rooms", location.href)
  endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:"
  const actors = [player, opponent]
  const nodes = actors.map(poseNodes)
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  let appliedRound = ""
  let appliedEffect = 0
  let appliedContact = 0

  function notify(next, message = "") {
    status = next
    reason = message
    onChange({ status, reason, code: membership?.code, rematchReady })
  }

  function send(payload) {
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 24_000) {
      socket.send(JSON.stringify(payload))
    }
  }

  function connect(intent) {
    const connection = new WebSocket(endpoint)
    socket = connection
    connection.addEventListener("open", () => {
      if (socket === connection) send(intent)
    })
    connection.addEventListener("message", ({ data }) => {
      if (socket !== connection) return
      const message = JSON.parse(data)
      if (message.type === "room") {
        membership = { code: message.code, seat: message.seat, token: message.token }
        player.setTeam(membership.seat === 1)
        opponent.setTeam(membership.seat === 0)
        deadline = 0
        lastInput = ""
        if (intent.type !== "resume") notify("waiting")
      } else if (message.type === "snapshot" && membership) {
        if (snapshot?.matchId !== message.matchId) rematchReady = false
        snapshot = message
        if (status !== message.status) notify(message.status)
      } else if (message.type === "error" || message.type === "ended") {
        disconnect()
        notify("ended", message.reason)
      }
    })
    connection.addEventListener("close", () => {
      if (socket !== connection) return
      if (!membership) {
        notify("ended", "无法连接联机服务器，请确认使用 npm start 启动游戏。")
        return
      }
      if (!deadline) deadline = performance.now() + 19_000
      notify("reconnecting")
      retry = setTimeout(() => {
        if (performance.now() >= deadline) {
          disconnect()
          notify("ended", "连接中断，重连超时。")
        } else if (membership) {
          connect({ type: "resume", code: membership.code, token: membership.token })
        }
      }, 750)
    })
  }

  function disconnect() {
    clearTimeout(retry)
    const connection = socket
    socket = null
    connection?.close()
    if (membership) {
      player.setTeam(false)
      opponent.setTeam(true)
    }
    membership = snapshot = null
    deadline = 0
    appliedRound = ""
    appliedEffect = 0
    appliedContact = 0
    rematchReady = false
  }

  function open(intent) {
    disconnect()
    notify("connecting")
    connect(intent)
  }

  function flushInput() {
    if (status !== "playing" || !membership) return
    const now = performance.now()
    const move = movementFor(snapshot.state.attackSeat !== membership.seat)
    const x = Math.round(move.x * 1000) / 1000
    const z = Math.round(move.y * 1000) / 1000
    const held = input.down("jump")
    const heldDribble = heldDribbleActions.reduce((bits, action, index) => bits | (input.down(action) ? 1 << index : 0), 0)
    const key = [x, z, held, heldDribble].join()
    const edges = actions.reduce((bits, action, index) => bits | (input.pressed(action) ? 1 << index : 0), 0)
    const taps = edges & ~sentTaps
    const up = input.released("jump") && !sentUp
    if (taps || up || key !== lastInput || now - lastSend > 100) {
      send({ type: "input", x, z, held, taps, up, heldDribble })
      lastInput = key
      lastSend = now
      sentTaps |= taps
      sentUp ||= up
    }
  }

  function frame(dt) {
    if (!snapshot || !membership) return null
    const { state } = snapshot
    const defending = state.attackSeat !== membership.seat
    const round = snapshot.matchId + ":" + state.round
    const snapped = round !== appliedRound
    const alpha = snapped ? 1 : 1 - Math.exp(-25 * dt)
    for (const [index, actor] of actors.entries()) {
      const source = snapshot.poses[Number(defending) ^ index]
      actor.root.position.lerp(position.fromArray(source), alpha)
      actor.rig.position.y = THREE.MathUtils.lerp(actor.rig.position.y, source[3], alpha)
      for (const [i, node] of nodes[index].entries()) node.quaternion.slerp(quaternion.fromArray(source, 4 + i * 4), alpha)
      actor.marker.position.set(actor.root.position.x, 0, actor.root.position.z)
    }
    ball.position.lerp(position.fromArray(snapshot.ball), alpha)
    flushInput()

    const impact = !snapped && snapshot.effect !== appliedEffect
    const contact = state.contactImpact
    const contactImpact = !snapped && contact?.count > appliedContact ? contact : null
    appliedContact = contact?.count ?? 0
    appliedEffect = snapshot.effect
    appliedRound = round
    return { state, defending, seat: membership.seat, snapped, impact, contactImpact }
  }

  return {
    open,
    frame,
    flushInput,
    clearInputEdges() { sentTaps = 0; sentUp = false },
    leave() { send({ type: "leave" }); disconnect() },
    rematch() { rematchReady = true; send({ type: "rematch" }); notify("finished") },
  }
}
