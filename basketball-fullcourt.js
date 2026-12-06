import { applyContactPose, contactImpactAt, knockbackSpeed, contactReach, contactCooldown, fallDuration, shoveDuration } from "./basketball-contact.js"
import { applyDunkGrip, chooseDunkStyle, dunkLabel, dunkReleaseHeight } from "./basketball-dunk-pose.js"
import { applyShotPose, shotBallPosition } from "./basketball-shot-pose.js"
import { Vector3, Line3, MathUtils } from "three"
import { court } from "./court.js"
import { applyCourtSteps, runSpeed, sprintSpeed, strideRadiansPerMeter } from "./basketball-gait.js"
import { positions, teams, roleFor, heightScaleFor, fullLength, basketZ, teamOf, teamAI, formationSpot, inFullcourtDunkZone, botShotChance, dunkPressure, nearestDefenderGap, inBotThreePointRange, updatePickAndRoll } from "./basketball-team-ai.js"

import { dribbleMoves } from "./basketball-dribble.js"

const clamp = MathUtils.clamp
const laneWidth = court.width / 2 - 0.35
const endLine = fullLength / 2 - 0.35
const fullcourtPace = 1.35
const shotHoldThreshold = 0.17
const quickStopIdeal = 0.40
const quickStopLimit = 0.68
const shotFollowTime = 0.34
const fakeDuration = 0.30
const dunkDuration = 0.56
const dunkRelease = 0.43
const dunkIdeal = 0.35
const dunkTimingLimit = 0.58
const ballRadius = 0.12
const reboundGravity = 12
const floorRestitution = 0.58
const dunkLandingTime = 0.24
const sprintImpactWindow = 0.16
const maxImpactRunup = 3.6
export const fullActions = ["pass", "steal", "jump", "sprint", "spin", "contact"]
export const fullHeldSkills = ["steal", "spin"]
const pointLine = new Line3()
const closest = new Vector3()
const target = new Vector3()
const hand = new Vector3()
const lastBall = new Vector3()
const ballPath = new Line3()

export function createFullcourt(actors, ballObject) {
  const players = actors.map((actor) => ({
    actor, velocity: new Vector3(), start: new Vector3(), stride: 0,
    swipe: 0, swipeHand: 1, jump: 0, cooldown: 0, sprint: 0, heldFor: 0, charge: 0, quickStop: false, shotFollow: 0, botGather: false, botDunkTiming: 0, fake: 0, gathered: false, landingTime: 0, landingHeight: 0, ballHand: 1, dribble: null, sprintCooldown: 0, sprintTravel: 0, sprintImpactTime: 0, dashDirection: new Vector3(),
    contactCooldown: 0, bracing: false, braceTime: 0, stagger: 0, fallen: false, fallSpeed: 0, knockback: new Vector3(),
  }))
  actors.forEach((actor, slot) => { actor.root.scale.y = heightScaleFor(slot) })
  const ball = ballObject.position
  const state = { players, ball, owner: -1, flight: null, attackingTeam: 0, pickAndRoll: null, nextScreenAt: 0 }
  let elapsed = 0
  let remaining = 24
  let scores = [0, 0]
  let teamNames = teams
  let winner = null
  let dunkImpact = null
  const contactImpacts = []
  let contactCount = 0
  let dunkCount = 0
  let callout = ""
  let pickupAfter = 0
  let inbound = 0
  let restart = null

  function acquire(slot) {
    state.pickAndRoll = null
    state.owner = slot
    state.attackingTeam = teamOf(slot)
    state.flight = null
    players[slot].heldFor = players[slot].charge = players[slot].fake = 0
    players[slot].gathered = players[slot].quickStop = false
    players[slot].botDunkTiming = players[slot].shotFollow = 0
    players[slot].botGather = false
    players[slot].botPlansThree = null
    players[slot].escape = players[slot].dribble = null
    players[slot].ballHand = 1
  }

  function inboundTo(team) {
    remaining = 24
    state.flight = null
    inbound = 0.32
    restart = null
    for (const [slot, player] of players.entries()) {
      const role = slot % positions.length
      const side = teamOf(slot)
      const ownSign = side === 0 ? 1 : -1
      player.actor.root.position.set([0, -4, 4, -2.2, 2.2][role] * ownSign, 0,
        ownSign * (side === team ? [2.6, 0.8, 0.8, -1.6, -2.5][role] : [1, 2.8, 2.8, 4.3, 5.1][role]))
      player.actor.root.rotation.y = side === 0 ? Math.PI : 0
      player.velocity.set(0, 0, 0)
      player.swipe = player.jump = player.cooldown = player.sprint = player.charge = player.sprintCooldown = 0
      player.dribble = null
      player.landingTime = player.fake = 0
      player.gathered = player.quickStop = false
      player.botDunkTiming = player.shotFollow = 0
      player.botGather = false
      player.contactCooldown = player.stagger = 0
      player.fallen = player.bracing = false
      player.braceTime = player.sprintTravel = player.sprintImpactTime = 0
    }
    const slot = team * positions.length
    acquire(slot)
    ball.copy(players[slot].actor.root.position)
    ball.y = 1
  }

  function passTarget(slot, direction) {
    if (state.owner !== slot || restart) return -1
    const origin = players[slot].actor.root.position
    const team = teamOf(slot)
    let selected = -1
    let best = -Infinity
    for (const [index, candidate] of players.entries()) {
      if (index === slot || teamOf(index) !== team) continue
      const end = candidate.actor.root.position
      const dx = end.x - origin.x
      const dz = end.z - origin.z
      const distance = Math.hypot(dx, dz)
      if (distance < 0.4) continue
      const alignment = direction ? (dx * direction.x + dz * direction.z) / distance : 0
      if (direction && alignment < 0.20) continue
      pointLine.set(origin, end)
      let lane = 3
      let open = 3
      for (const [opponent, defender] of players.entries()) {
        if (teamOf(opponent) === team) continue
        const position = defender.actor.root.position
        lane = Math.min(lane, pointLine.closestPointToPoint(position, true, closest).distanceTo(position))
        open = Math.min(open, position.distanceTo(end))
      }
      const humanBonus = !players[slot].human && candidate.human ? 1.4 : 0
      const arcDistance = Math.hypot(end.x, end.z - basketZ(team))
      const openThree = !players[slot].human && open > 1.65 && lane > 0.85 &&
        inBotThreePointRange(arcDistance)
      const play = state.pickAndRoll
      const openRoll = play?.handler === slot && play.phase === "roll" && play.screener === index &&
        !candidate.stagger && open > 1.2 && lane > 0.85 && distance < 7 &&
        Math.abs(end.z - basketZ(team)) + 0.85 < Math.abs(origin.z - basketZ(team))
      const score = alignment * 4 + lane * 1.15 + open * 0.55 - distance * 0.14 + humanBonus +
        (openThree ? 1.65 : 0) + (openRoll ? 2.8 : 0)
      if (score > best) { best = score; selected = index }
    }
    return selected
  }

  function launchPass(slot, direction, receiver = passTarget(slot, direction)) {
    if (receiver < 0) { callout = "这个方向没有队友"; return }
    const destination = players[receiver].actor.root.position.clone()
    const duration = clamp(ball.distanceTo(destination) / 12, 0.21, 1.65)
    if (!restart) destination.addScaledVector(players[receiver].velocity, duration * 0.65)
    destination.x = clamp(destination.x, -laneWidth, laneWidth)
    destination.z = clamp(destination.z, -endLine, endLine)
    destination.y = 1.24
    state.flight = { kind: "pass", origin: ball.clone(), target: destination, duration, time: 0, slot, receiver }
    state.owner = -1
    callout = state.pickAndRoll?.phase === "roll" && state.pickAndRoll.screener === receiver ? "传给顺下队友" : "传球"
  }

  function shotWindow(slot, distance, planarPressure = false) {
    const position = players[slot].actor.root.position
    const team = teamOf(slot)
    const pressure = players.some((opponent, index) => {
      if (teamOf(index) === team) return false
      const other = opponent.actor.root.position
      const gap = planarPressure ? Math.hypot(other.x - position.x, other.z - position.z) : other.distanceTo(position)
      return gap < 1.25
    })
    const role = roleFor(slot)
    const closeFinish = slot % positions.length >= 3 && distance < 3 ? 0.026 : 0
    return clamp(0.23 - distance * 0.014 - (pressure ? 0.067 : 0) + role.shooting + closeFinish, 0.047, 0.22)
  }

  function quickStopWindow(slot, distance) {
    return clamp(shotWindow(slot, distance, true) * 0.34, 0.017, 0.059)
  }

  function quickStopLift(timing, slot) {
    const progress = clamp((timing - 0.105) / 0.62, 0, 1)
    return 0.74 * roleFor(slot).jump * Math.sin(Math.PI * progress)
  }

  function shotLift(player) {
    if (player.fake && !player.charge) return Math.sin(Math.PI * (1 - player.fake / fakeDuration))
    return MathUtils.smoothstep(player.charge, 0, 0.27)
  }

  function recoveringFromShot(player, slot) {
    const flight = state.flight
    return player.shotFollow > 0 || (player.jump > 0 && flight?.kind === "shot" && flight.slot === slot)
  }

  function launchShot(slot, timing, robotShot) {
    const team = teamOf(slot)
    const player = players[slot]
    const position = player.actor.root.position
    const quickStop = player.quickStop
    const lift = quickStop ? quickStopLift(timing, slot) : 0
    const origin = shotBallPosition(player.actor, 1, 1, new Vector3())
    if (quickStop) origin.y += lift - position.y
    else origin.y = Math.max(origin.y, 1.95 * heightScaleFor(slot))
    const destination = new Vector3(0, court.rimY, basketZ(team))
    const distance = position.distanceTo(new Vector3(0, 0, destination.z))
    let made
    if (robotShot) {
      const defenderGap = nearestDefenderGap(players, slot)
      made = distance <= 10 && Math.random() < botShotChance(slot, distance, defenderGap)
    } else {
      const ideal = quickStop ? quickStopIdeal : 0.56
      const window = quickStop ? quickStopWindow(slot, distance) : shotWindow(slot, distance)
      made = distance <= 10 && Math.abs(timing - ideal) <= window
    }
    if (!made) destination.x = (slot % 2 ? 1 : -1) * 0.24
    state.flight = { kind: "shot", origin, target: destination, duration: clamp(0.75 + distance * 0.07, 0.8, 1.6),
      time: 0, slot, made, points: distance > court.arc ? 3 : 2 }
    if (quickStop) {
      player.landingTime = dunkLandingTime
      player.landingHeight = lift
    } else player.jump = 0.48
    player.shotFollow = shotFollowTime
    player.botGather = false
    player.charge = 0
    player.quickStop = false
    state.owner = -1
    callout = quickStop ? "急停跳投" : "投篮"
  }

  function dunkWindow(slot) {
    return 0.095 / (1 + Math.min(2.5, dunkPressure(players, slot)))
  }

  function canDunk(slot) {
    const player = players[slot]
    return !restart && !player.gathered && inFullcourtDunkZone(player.actor.root.position, teamOf(slot))
  }

  function launchDunk(slot, timing) {
    const player = players[slot]
    const team = teamOf(slot)
    const rim = new Vector3(0, court.rimY, basketZ(team))
    const landing = rim.clone()
    landing.y = 0
    landing.z += team === 0 ? 0.30 : -0.30
    state.flight = { kind: "dunk", origin: ball.clone(), target: rim, landing, slot,
      grip: new Vector3(), style: chooseDunkStyle(),
      start: player.actor.root.position.clone(), duration: dunkDuration, time: 0, points: 2,
      made: Math.abs(timing - dunkIdeal) <= dunkWindow(slot) }
    player.charge = player.sprint = player.botDunkTiming = 0
    state.owner = -1
    callout = dunkLabel(state.flight.style)
  }

  function landDunker(slot) {
    const player = players[slot]
    player.landingHeight = player.actor.root.position.y
    player.landingTime = dunkLandingTime
  }

  function loose(text, toward) {
    state.owner = -1
    state.flight = { kind: "loose", origin: ball.clone(), target: ball.clone(), time: 0, duration: 0.46 }
    if (toward) {
      target.subVectors(toward, ball).setY(0).setLength(0.57)
      state.flight.target.add(target)
    }
    pickupAfter = elapsed + 0.32
    callout = text
  }

  function finishDribble(player) {
    if (!player.dribble) return
    const { time, duration, to } = player.dribble
    if (time >= duration / 2) player.ballHand = to
    player.dribble = null
  }

  function moveDribble(player, kind, control, slot, dt) {
    if (kind) {
      finishDribble(player)
      const { actor, ballHand } = player
      const position = actor.root.position
      const yaw = Math.atan2(-position.x, basketZ(teamOf(slot)) - position.z)
      player.dribble = { ...dribbleMoves[kind], kind, from: ballHand, to: 1 - ballHand,
        side: ballHand ? 1 : -1, yaw, entry: actor.root.rotation.y, time: 0, hold: 0, holding: true }
      player.sprint = 0
    }
    const move = player.dribble
    if (!move) return
    const previous = MathUtils.smoothstep(move.time, 0, move.duration)
    const before = previous * (move.width + move.extraWidth * move.hold / move.maxHold)
    move.time = Math.min(move.duration, move.time + dt)
    move.holding &&= Boolean(control?.heldSkills & (move.kind === "spin" ? 2 : 1))
    if (move.holding) move.hold = Math.min(move.maxHold, move.hold + dt)
    const progress = MathUtils.smoothstep(move.time, 0, move.duration)
    const lateral = (progress * (move.width + move.extraWidth * move.hold / move.maxHold) - before) * move.side / dt
    const forward = (progress - previous) * move.drive / dt
    player.velocity.set(-Math.cos(move.yaw) * lateral + Math.sin(move.yaw) * forward, 0,
      Math.sin(move.yaw) * lateral + Math.cos(move.yaw) * forward)
  }

  function startRebound(flight) {
    const velocity = new Vector3()
    const origin = flight.start ?? flight.origin
    const side = Math.sign(ball.x) || (flight.slot % 2 ? 1 : -1)
    velocity.subVectors(origin, flight.target).setY(0)
    if (velocity.lengthSq() < 0.01) velocity.z = teamOf(flight.slot) ? -1 : 1
    velocity.setLength(2.8)
    velocity.x += side * 1.5
    velocity.y = flight.kind === "dunk" ? 1.5 : 2.4
    state.flight = { kind: "rebound", velocity, settled: false }
    callout = flight.kind === "dunk" ? "扣篮打铁 · 篮板球" : "投篮打铁 · 篮板球"
  }

  function updateRebound(flight, dt) {
    if (flight.settled) return
    const { velocity } = flight
    ball.addScaledVector(velocity, dt)
    ball.y -= 0.5 * reboundGravity * dt * dt
    velocity.y -= reboundGravity * dt
    if (ball.y <= ballRadius && velocity.y < 0) {
      ball.y = ballRadius
      velocity.y *= -floorRestitution
      velocity.x *= 0.71
      velocity.z *= 0.71
      if (velocity.y < 0.85) flight.settled = true
    }
    if (Math.abs(ball.x) > laneWidth) {
      ball.x = clamp(ball.x, -laneWidth, laneWidth)
      velocity.x *= -0.55
    }
    if (Math.abs(ball.z) > endLine) {
      ball.z = clamp(ball.z, -endLine, endLine)
      velocity.z *= -0.55
    }
  }

  function awardRebound(slot) {
    remaining = teamOf(slot) === state.attackingTeam ? 14 : 24
    acquire(slot)
    callout = "抢到篮板"
  }

  function catchRebound() {
    let catcher = -1
    let contact = 0.31 ** 2
    for (const [slot, player] of players.entries()) {
      if (player.stagger || player.jump <= 0.10 || player.jump >= 0.52) continue
      for (const palm of player.actor.hands) {
        palm.getWorldPosition(hand)
        const gap = ballPath.closestPointToPoint(hand, true, closest).distanceToSquared(hand)
        if (gap < contact) { contact = gap; catcher = slot }
      }
    }
    if (catcher >= 0) awardRebound(catcher)
  }

  function updateBall(dt) {
    const flight = state.flight
    if (flight) {
      if (flight.kind === "rebound") { updateRebound(flight, dt); return }
      flight.time += dt
      if (flight.kind === "dunk") {
        const drop = MathUtils.smoothstep(flight.time, dunkRelease, flight.duration)
        ball.lerpVectors(flight.grip, flight.target, drop)
        return
      }
      const t = Math.min(1, flight.time / flight.duration)
      ball.lerpVectors(flight.origin, flight.target, t)
      if (flight.kind === "loose") {
        ball.y = MathUtils.lerp(flight.origin.y, 0.12, t)
      } else ball.y += Math.sin(t * Math.PI) * (flight.kind === "shot" ? 2.05 : 0.44)
      return
    }
    if (state.owner < 0) return
    const holder = players[state.owner]
    const { actor, dribble } = holder
    if (!restart && (holder.charge || holder.gathered || holder.fake) && !canDunk(state.owner)) {
      shotBallPosition(actor, shotLift(holder), 0, ball)
      return
    }
    actor.hands[holder.ballHand].getWorldPosition(ball)
    if (dribble) {
      const phase = dribble.time / dribble.duration
      actor.hands[dribble.to].getWorldPosition(hand)
      if (dribble.kind === "between") {
        target.set(0, 0.13, 0.07)
        actor.root.localToWorld(target)
        if (phase < 0.5) ball.lerp(target, phase * 2)
        else ball.lerpVectors(target, hand, phase * 2 - 1)
      } else {
        ball.lerp(hand, MathUtils.smoothstep(phase, 0.45, 0.9))
        ball.y = MathUtils.lerp(ball.y, 0.13, Math.sin(Math.PI * phase) ** 2)
      }
      return
    }
    if (!holder.charge && !holder.gathered && !restart) ball.y = MathUtils.lerp(0.13, ball.y, Math.abs(Math.cos(elapsed * 8.5)))
  }

  function contactBall() {
    const flight = state.flight
    for (const [slot, player] of players.entries()) {
      if (teamOf(slot) === state.attackingTeam) continue
      const swiping = player.swipe > 0.065 && player.swipe < 0.23
      const blocking = player.jump > 0.11 && player.jump < 0.47 && (flight?.kind === "shot" || flight?.kind === "dunk")
      if (!swiping && !blocking) continue
      if (!blocking && state.owner < 0 && flight?.kind !== "pass") continue
      for (const palm of blocking ? player.actor.hands : [player.actor.hands[player.swipeHand]]) {
        palm.getWorldPosition(hand)
        if (ballPath.closestPointToPoint(hand, true, closest).distanceToSquared(hand) > 0.25 ** 2) continue
        if (blocking) {
          if (flight.kind === "dunk") landDunker(flight.slot)
          loose(flight.kind === "dunk" ? "扣篮被封盖" : "封盖")
          return
        }
        if (!flight) { loose("掏球", player.actor.root.position); return }
        acquire(slot)
        remaining = 24
        callout = "截传成功"
        return
      }
    }
  }

  function prepareBaselineInbound(team) {
    const receiver = team * positions.length
    const sign = team === 0 ? 1 : -1
    const baseline = sign * (fullLength / 2 + 0.22)
    const spot = new Vector3(sign * 1.3, 0, baseline)
    let inbounder = receiver + 1
    for (let slot = receiver + 2; slot < receiver + positions.length; slot++) {
      if (players[slot].actor.root.position.distanceToSquared(spot) <
          players[inbounder].actor.root.position.distanceToSquared(spot)) inbounder = slot
    }
    restart = { stage: "collect", inbounder, receiver, spot,
      outlet: new Vector3(-sign * 1.7, 0, baseline - sign * 3.9), hold: 0 }
    state.attackingTeam = team
    state.flight.target.copy(spot)
    remaining = 24
    for (const player of players) {
      player.sprint = player.swipe = player.charge = player.botDunkTiming = 0
      player.quickStop = player.botGather = false
      player.dribble = null
      player.stagger = player.sprintTravel = player.sprintImpactTime = 0
    }
  }

  function baselineMovement(player, slot, dt) {
    const { inbounder, receiver, spot, outlet, stage } = restart
    if (slot === inbounder && stage !== "pass") target.copy(spot)
    else if (slot === receiver) target.copy(outlet)
    else {
      const team = teamOf(slot)
      const formation = formationSpot(team, slot % positions.length, team === state.attackingTeam)
      target.set(formation.x, 0, formation.z)
    }
    player.velocity.subVectors(target, player.actor.root.position).setY(0)
      .divideScalar(dt).clampLength(0, runSpeed * fullcourtPace * roleFor(slot).speed)
  }

  function advanceBaselineInbound(dt) {
    const { inbounder, receiver, spot, outlet } = restart
    const sender = players[inbounder].actor
    if (restart.stage === "collect") {
      if (state.flight.time < state.flight.duration || sender.root.position.distanceTo(spot) > 0.12) return
      acquire(inbounder)
      restart.stage = "hold"
      callout = "准备底线发球"
    } else if (restart.stage === "hold") {
      restart.hold += dt
      if (restart.hold < 0.25 || players[receiver].actor.root.position.distanceTo(outlet) > 0.65) return
      launchPass(inbounder, null, receiver)
      restart.stage = "pass"
      callout = "底线发球"
    } else if (state.flight.time >= state.flight.duration) {
      resolveBall()
      if (state.owner === receiver) callout = "接到发球"
      restart = null
    }
  }

  function resolveBall() {
    const flight = state.flight
    if (!flight || (flight.kind === "rebound" ? !flight.settled : flight.time < flight.duration)) return
    if (flight.kind === "shot" || flight.kind === "dunk") {
      const team = teamOf(flight.slot)
      if (!flight.made) {
        if (flight.kind === "dunk") landDunker(flight.slot)
        startRebound(flight)
      } else {
        scores[team] += flight.points
        callout = flight.kind === "dunk" ? dunkLabel(flight.style) + " · " + teamNames[team] + " +2" : teamNames[team] + " +" + flight.points
        if (flight.kind === "dunk") {
          landDunker(flight.slot)
          dunkImpact = { count: ++dunkCount, team }
        }
        if (scores[team] >= 21) winner = team
        else {
          loose(callout)
          prepareBaselineInbound(1 - team)
        }
      }
      return
    }
    if (flight.kind === "pass") {
      const { actor, fallen, stagger } = players[flight.receiver]
      const receiver = actor.root.position
      if (!(fallen && stagger) && Math.hypot(receiver.x - ball.x, receiver.z - ball.z) < 1.45) acquire(flight.receiver)
      else loose("传球落地")
      return
    }
    if (flight.kind !== "rebound" && elapsed < pickupAfter) return
    let nearest = -1
    let distance = 0.82
    for (const [slot, { actor, fallen, stagger }] of players.entries()) {
      if (fallen && stagger) continue
      const gap = Math.hypot(actor.root.position.x - ball.x, actor.root.position.z - ball.z)
      if (gap < distance) { distance = gap; nearest = slot }
    }
    if (nearest < 0) return
    if (flight.kind === "rebound") { awardRebound(nearest); return }
    if (teamOf(nearest) !== state.attackingTeam) remaining = 24
    acquire(nearest)
    callout = "拿到球权"
  }

  function applyContact(attackerSlot, defenderSlot, fallen) {
    const attacker = players[attackerSlot]
    const defender = players[defenderSlot]
    attacker.contactCooldown = contactCooldown
    // Bots have to visibly plant and spread their arms before the stance can absorb a hit.
    const resisted = defender.bracing && (defender.human || defender.braceTime >= 0.10)
    fallen &&= !resisted
    defender.bracing = resisted
    defender.stagger = fallen ? fallDuration : shoveDuration
    defender.fallen = fallen
    const runup = attacker.sprintImpactTime > 0 ? attacker.sprintTravel : 0
    defender.fallSpeed = 10.2 + 1.45 * runup
    attacker.sprintTravel = attacker.sprintImpactTime = 0
    defender.sprintTravel = defender.sprintImpactTime = 0
    defender.knockback.subVectors(defender.actor.root.position, attacker.actor.root.position).setY(0).normalize()
    contactImpacts.push({ ...contactImpactAt(attacker.actor, defender.actor, fallen, ++contactCount),
      attacker: attackerSlot, defender: defenderSlot })
    if (contactImpacts.length > 8) contactImpacts.shift()
    defender.quickStop = defender.botGather = false
    defender.shotFollow = 0
    defender.charge = defender.sprint = defender.swipe = defender.jump = defender.landingTime = defender.botDunkTiming = 0
    finishDribble(defender)
    if (fallen && state.owner === defenderSlot) {
      loose("对抗倒地 · 掉球", closest.copy(ball).add(defender.knockback))
      state.flight.target.x = clamp(state.flight.target.x, -laneWidth, laneWidth)
      state.flight.target.z = clamp(state.flight.target.z, -endLine, endLine)
    } else callout = fallen ? "对抗倒地" : "对抗撞开"
  }

  function resolveContact(controls, dt) {
    for (const [slot, player] of players.entries()) {
      const control = controls[slot]
      const team = teamOf(slot)
      const holding = state.owner === slot
      if (player.contactCooldown || player.stagger || player.jump || player.landingTime ||
          (holding && (player.charge || player.gathered || control?.held || control?.taps.has("jump"))) ||
          (team === state.attackingTeam && !holding)) continue
      if (control && !control.taps.has("contact")) continue
      if (!control && !holding && state.owner < 0) continue
      const direction = control?.contactDirection
      const origin = player.actor.root.position
      let chosen = -1
      let nearest = contactReach
      for (const [index, other] of players.entries()) {
        if (teamOf(index) === team || other.stagger ||
            (state.flight?.kind === "dunk" && state.flight.slot === index) ||
            (!control && !holding && index !== state.owner)) continue
        target.subVectors(other.actor.root.position, origin).setY(0)
        const gap = target.length()
        if (gap < 0.001 || gap > nearest || (direction && target.dot(direction) < gap * 0.57)) continue
        chosen = index
        nearest = gap
      }
      if (chosen >= 0 && (control || Math.random() < dt * (holding ? 0.52 : 0.33))) {
        applyContact(slot, chosen, control ? Boolean(direction) : Math.random() < 0.28)
      }
    }
  }

  function pose(player, slot, dt) {
    const { actor, velocity } = player
    const defending = teamOf(slot) !== state.attackingTeam
    const holding = state.owner === slot
    const guard = defending && player.bracing
    const dunk = state.flight?.kind === "dunk" && state.flight.slot === slot ? state.flight : null
    const screening = isScreening(slot)
    const speed = velocity.length()
    const braking = holding && player.quickStop ? 1 - MathUtils.smoothstep(player.charge, 0.06, 0.21) : 0
    const fakeLift = holding && player.fake > 0 ? Math.sin(Math.PI * (1 - player.fake / fakeDuration)) : 0
    actor.root.position.y = player.jump ? 0.72 * roleFor(slot).jump * Math.sin(Math.PI * player.jump / 0.60) : 0
    if (player.landingTime) actor.root.position.y = player.landingHeight * (player.landingTime / dunkLandingTime) ** 1.4
    actor.rig.position.y = -0.05
    if (dunk) {
      const time = dunk.time + dt
      const rise = Math.sin(Math.PI / 2 * MathUtils.smoothstep(time, 0, dunkRelease))
      actor.root.position.y = MathUtils.lerp(dunk.start.y, dunkReleaseHeight(actor, dunk.target), rise) *
        (1 - 0.18 * MathUtils.smoothstep(time, dunkRelease, dunkDuration))
    } else if (holding && player.quickStop) {
      actor.root.position.y = quickStopLift(player.charge, slot)
    } else if (holding && player.charge > shotHoldThreshold && canDunk(slot)) {
      actor.root.position.y = 0.32 * MathUtils.smoothstep(player.charge, shotHoldThreshold, dunkIdeal)
    }
    actor.rig.rotation.set(0, 0, 0)
    const hoop = basketZ(teamOf(slot))
    const focus = dunk ? dunk.target : screening ? players[state.pickAndRoll.handler].actor.root.position
      : recoveringFromShot(player, slot) ? target.set(0, 0, hoop)
      : state.flight?.kind === "rebound" ? ball : restart?.inbounder === slot && restart.stage === "hold" ? restart.outlet : defending ? ball : velocity.lengthSq() > 0.4 && !player.charge ? target.copy(actor.root.position).add(velocity)
      : target.set(0, 0, hoop)
    const dx = focus.x - actor.root.position.x
    const dz = focus.z - actor.root.position.z
    if (Math.hypot(dx, dz) > 0.08) {
      const yaw = actor.root.rotation.y
      const angle = MathUtils.euclideanModulo(Math.atan2(dx, dz) - yaw + Math.PI, Math.PI * 2) - Math.PI
      actor.root.rotation.y += angle * Math.min(1, dt * 20)
    }
    const dribble = holding ? player.dribble : null
    if (dribble?.kind === "spin") {
      const turn = MathUtils.smoothstep(dribble.time, 0, dribble.duration)
      const entryOffset = MathUtils.euclideanModulo(dribble.entry - dribble.yaw + Math.PI, 2 * Math.PI) - Math.PI
      actor.root.rotation.y = dribble.yaw + entryOffset * (1 - turn) + dribble.side * 2 * Math.PI * turn
    }
    const dip = dribble?.kind === "between" ? Math.sin(Math.PI * dribble.time / dribble.duration) : 0
    const bump = Math.sin(Math.PI * MathUtils.clamp((contactCooldown - player.contactCooldown) / 0.20, 0, 1))
    actor.waist.rotation.y = actor.waist.rotation.z = 0
    actor.waist.rotation.x = (defending ? 0.34 : 0.22 + dip * 0.36) + 0.31 * bump + 0.24 * braking
    if (dunk) actor.waist.rotation.x = 0
    actor.rig.position.y -= dip * 0.09
    for (const [index, arm] of actor.arms.entries()) {
      const side = index ? 1 : -1
      actor.hands[index].rotation.set(0, 0, 0)
      const jump = player.jump > 0 || player.landingTime > 0
      arm.rotation.set(jump ? -2.48 : holding ? (player.charge ? -1.55 : -0.60 - fakeLift * 1.45) : -0.27, 0,
        side * 0.2)
      actor.elbows[index].rotation.x = jump ? -0.18 : -0.38 - fakeLift * 0.24
      if (guard && !jump) {
        arm.rotation.set(0, 0, side * Math.PI / 2)
        actor.elbows[index].rotation.x = 0
      }
      if (dip) arm.rotation.x -= (index === dribble.to ? 0.48 : 0.32) * dip
      const reaching = index === player.swipeHand && player.swipe > 0.055 && player.swipe < 0.26
      const contesting = defending && jump && (state.flight?.kind === "shot" || state.flight?.kind === "dunk") &&
        Math.hypot(ball.x - actor.root.position.x, ball.z - actor.root.position.z) < 1.25
      const rebounding = jump && state.flight?.kind === "rebound"
      if (dunk) {
        const follow = MathUtils.smoothstep(dunk.time + dt, dunkRelease, dunkDuration)
        arm.rotation.set(-2.25 + 0.98 * follow, 0, side * 0.23)
        actor.elbows[index].rotation.x = -0.24 - 0.26 * follow
        if (dunk.style === "tomahawk" && index === 0) arm.rotation.set(-0.62, 0, -1.0 + 0.5 * follow)
      } else if (reaching || contesting || rebounding) {
        actor.torso.worldToLocal(hand.copy(ball)).sub(arm.position).normalize()
        arm.quaternion.setFromUnitVectors(downArm, hand)
        actor.elbows[index].rotation.x = contesting || rebounding ? -0.04 : -0.10
      }
      actor.legs[index].rotation.set(dunk ? -0.64 : -0.22, 0, side * (defending ? 0.22 : 0.10))
      actor.knees[index].rotation.set(dunk ? 1.02 : 0.50 + braking * 0.60, 0, 0)
      actor.feet[index].rotation.set(-0.28, 0, 0)
      if (screening) {
        arm.rotation.set(-0.48, 0, side * 0.13)
        actor.elbows[index].rotation.x = -1.08
        actor.legs[index].rotation.set(-0.52, 0, side * 0.29)
        actor.knees[index].rotation.x = 0.90
      }
    }
    if (player.shotFollow > 0 && !player.stagger) {
      const release = 1 - player.shotFollow / shotFollowTime
      const hold = 1 - MathUtils.smoothstep(release, 0.53, 1)
      applyShotPose(actor, hold, hold, hold)
    } else if (holding && !restart && !dunk && (player.charge || player.fake || player.gathered) &&
        !canDunk(slot) && !player.stagger) {
      applyShotPose(actor, shotLift(player), 0, 0)
    }
    applyContactPose(actor, player)
    if (dunk) {
      const holdingBall = dunk.time < dunkRelease
      const follow = holdingBall ? 0 : MathUtils.smoothstep(dunk.time + dt, dunkRelease, dunkDuration)
      applyDunkGrip(actor, dunk.style, dunk.origin, dunk.target, Math.min(1, (dunk.time + dt) / dunkRelease),
        holdingBall ? dunk.grip : null, follow)
    }
    if (speed > 0.23 && !screening && !dunk && !player.jump && !player.landingTime && !(player.stagger && player.fallen)) {
      const speedBlend = MathUtils.smoothstep(speed, runSpeed, sprintSpeed)
      player.stride += speed * dt * strideRadiansPerMeter / (1.12 + speedBlend * 0.22)
      applyCourtSteps(actor, velocity, player.stride, defending, {
        swingArms: !guard && !dribble && !player.charge && !player.fake && !player.swipe && !player.stagger,
        dribbleHand: holding ? player.ballHand : -1,
      })
    }
  }
  const downArm = new Vector3(0, -1, 0)

  function isScreening(slot) {
    const play = state.pickAndRoll
    return play?.phase === "screen" && play.screener === slot && play.handler === state.owner
  }

  function step(dt, controls) {
    if (winner !== null) return
    elapsed += dt
    if (inbound > 0) {
      inbound -= dt
      players.forEach((player, slot) => pose(player, slot, dt))
      updateBall(dt)
      return
    }
    if (restart === null && state.flight?.kind !== "rebound") remaining -= dt
    if (restart === null && remaining <= 0 && state.flight?.kind !== "shot" && state.flight?.kind !== "dunk" && state.flight?.kind !== "rebound") {
      callout = "进攻超时"
      inboundTo(1 - state.attackingTeam)
      return
    }
    lastBall.copy(ball)
    const ballHandler = players[state.owner]
    for (const [slot, player] of players.entries()) {
      const control = controls[slot]
      player.human = Boolean(control)
      const defending = !restart && teamOf(slot) !== state.attackingTeam
      const keepBrace = player.bracing && player.stagger > 0 && !player.fallen
      const wantsBrace = control ? Boolean(control.heldSkills & (1 << fullHeldSkills.indexOf("spin")))
        : Boolean(ballHandler?.sprint && player.actor.root.position.distanceTo(ballHandler.actor.root.position) < 1.75)
      player.braceTime = player.bracing ? player.braceTime + dt : 0
      player.bracing = defending && !player.jump && !player.swipe && (player.stagger ? keepBrace : wantsBrace)
      if (!player.bracing) player.braceTime = 0
    }
    if (!restart) resolveContact(controls, dt)
    const previousScreenPhase = state.pickAndRoll?.phase
    if (restart) state.pickAndRoll = null
    else updatePickAndRoll(state, dt, elapsed)
    const play = state.pickAndRoll
    if (play?.phase !== previousScreenPhase) {
      if (play?.phase === "screen") callout = "队友掩护"
      if (play?.phase === "roll") callout = "队友顺下"
    }
    for (const [slot, player] of players.entries()) {
      const control = controls[slot]
      const position = player.actor.root.position
      player.start.copy(position)
      player.sprint = Math.max(0, player.sprint - dt)
      player.sprintImpactTime = Math.max(0, player.sprintImpactTime - dt)
      player.sprintCooldown = Math.max(0, player.sprintCooldown - dt)
      player.swipe = Math.max(0, player.swipe - dt)
      player.jump = Math.max(0, player.jump - dt)
      player.fake = Math.max(0, player.fake - dt)
      player.shotFollow = Math.max(0, player.shotFollow - dt)
      player.landingTime = Math.max(0, player.landingTime - dt)
      player.cooldown = Math.max(0, player.cooldown - dt)
      player.contactCooldown = Math.max(0, player.contactCooldown - dt)
      player.stagger = Math.max(0, player.stagger - dt)
      if (restart) { baselineMovement(player, slot, dt); continue }
      if (player.stagger) {
        player.velocity.copy(player.knockback).multiplyScalar(knockbackSpeed(player))
        continue
      }
      if (state.flight?.kind === "dunk" && state.flight.slot === slot) continue
      const holding = state.owner === slot
      if (!control && !holding && recoveringFromShot(player, slot)) {
        player.velocity.set(0, 0, 0)
        continue
      }
      const roller = play?.phase === "roll" ? players[play.screener].actor.root.position : null
      const hoop = basketZ(teamOf(slot))
      const rollPass = !control && holding && !player.charge && roller &&
        Math.abs(roller.z - hoop) + 0.85 < Math.abs(position.z - hoop) &&
        roller.distanceToSquared(position) < 6 ** 2 &&
        nearestDefenderGap(players, play.screener) > 1.35 && passTarget(slot) === play.screener
      const decision = control ? null : rollPass ? "pass" : holding && player.botGather ? "shoot" : holding && player.botDunkTiming ? "dunk" : holding && player.gathered
        ? (passTarget(slot) >= 0 ? "pass" : "shoot")
        : teamAI(state, player, slot, target, dt, elapsed)
      if (!control && holding && (player.gathered || player.botDunkTiming || decision === "shoot" || rollPass)) target.copy(position)
      if (control) player.velocity.set(control.x, 0, control.z).clampLength(0, 1)
      else player.velocity.subVectors(target, position).setY(0).clampLength(0, 1)
      const speedFactor = roleFor(slot).speed * fullcourtPace
      player.velocity.multiplyScalar((control || decision === "press" ? runSpeed : 4.05) * speedFactor)
      const sprint = control?.taps.has("sprint") && !player.sprintCooldown && !player.charge && !(holding && player.gathered)
      if (sprint) {
        finishDribble(player)
        player.dashDirection.copy(player.velocity)
        if (player.dashDirection.lengthSq() < 0.01) player.dashDirection.set(-position.x, 0, basketZ(teamOf(slot)) - position.z)
        if (!player.dashDirection.lengthSq()) player.dashDirection.z = teamOf(slot) ? 1 : -1
        player.dashDirection.normalize()
        player.sprintTravel = player.sprintImpactTime = 0
        player.sprint = 0.29
        player.sprintCooldown = 0.85
      }
      if (holding) {
        player.heldFor += dt
        const dunkReady = canDunk(slot)
        const botDunk = decision === "dunk" && dunkReady
        if (botDunk && !player.botDunkTiming) player.botDunkTiming = dunkIdeal + (Math.random() * 2 - 1) * 0.13
        if (!botDunk) player.botDunkTiming = 0
        const botShot = decision === "shoot"
        player.botGather = botShot
        const gathering = control?.taps.has("jump") || control?.held || player.charge || botDunk || botShot
        if (gathering || control?.taps.has("pass")) {
          finishDribble(player)
          player.sprint = 0
        } else if (!sprint && !player.gathered) {
          const kind = control?.taps.has("spin") ? "spin" : control?.taps.has("steal") ? "between" : null
          moveDribble(player, kind, control, slot, dt)
        }
        if (control?.held || control?.taps.has("jump") || botDunk || botShot) {
          if (!player.charge && control && !dunkReady && !player.gathered) {
            player.quickStop = control.x ** 2 + control.z ** 2 > 0.1
          }
          player.charge += dt
        }
        const letGo = control?.up && player.charge > 0
        if (letGo && player.charge < shotHoldThreshold) {
          player.charge = 0
          player.fake = fakeDuration
          player.quickStop = false
          player.gathered = true
          callout = "投篮假动作"
        } else if (dunkReady && (botDunk ? player.charge >= player.botDunkTiming : letGo || (control && player.charge >= dunkTimingLimit))) {
          launchDunk(slot, player.charge)
          player.velocity.set(0, 0, 0)
        } else if ((botShot && player.charge >= 0.31) || letGo || player.charge >= (player.quickStop ? quickStopLimit : 0.95)) {
          launchShot(slot, player.charge, botShot)
        } else if (decision === "pass" || control?.taps.has("pass")) {
          launchPass(slot, control?.passDirection)
          if (state.owner !== slot) { player.charge = 0; player.quickStop = false }
        }
        if (player.charge || player.gathered) player.velocity.set(0, 0, 0)
        else if (player.sprint) player.velocity.copy(player.dashDirection).multiplyScalar(sprintSpeed * speedFactor)
      } else {
        finishDribble(player)
        if (player.sprint) player.velocity.copy(player.dashDirection).multiplyScalar(sprintSpeed * speedFactor)
        if (state.flight?.kind === "rebound") {
          if (!player.cooldown && (decision === "rebound" || control?.taps.has("jump"))) {
            player.jump = 0.60
            player.cooldown = 0.78
          }
          continue
        }
        if (teamOf(slot) === state.attackingTeam) continue
        if (!player.cooldown && (decision === "steal" || control?.taps.has("steal"))) {
          player.swipe = 0.32
          player.cooldown = 0.62
          player.swipeHand = player.actor.hands[0].getWorldPosition(hand).distanceToSquared(ball) <
            player.actor.hands[1].getWorldPosition(closest).distanceToSquared(ball) ? 0 : 1
        } else if (!player.cooldown && (decision === "block" || control?.taps.has("jump"))) {
          player.jump = 0.60
          player.cooldown = 0.78
        }
      }
    }
    for (const [slot, player] of players.entries()) {
      const position = player.actor.root.position
      const dunk = state.flight?.kind === "dunk" && state.flight.slot === slot ? state.flight : null
      if (dunk) {
        const lift = MathUtils.smoothstep(dunk.time + dt, 0.08, dunkRelease)
        position.x = MathUtils.lerp(dunk.start.x, dunk.landing.x, lift)
        position.z = MathUtils.lerp(dunk.start.z, dunk.landing.z, lift)
      } else position.addScaledVector(player.velocity, dt)
      for (const [index, other] of players.entries()) {
        if (slot === index || dunk || isScreening(slot) || (state.owner === slot && player.gathered && !isScreening(index))) continue
        const obstacle = other.actor.root.position
        target.subVectors(position, obstacle).setY(0)
        if (target.lengthSq() < 0.74 ** 2 && target.lengthSq() > 0.000001) {
          position.x = obstacle.x + target.setLength(0.74).x
          position.z = obstacle.z + target.z
        }
      }
      position.x = clamp(position.x, -laneWidth, laneWidth)
      const baselineLimit = restart?.inbounder === slot || Math.abs(player.start.z) > endLine
        ? fullLength / 2 + 0.22 : endLine
      position.z = clamp(position.z, -baselineLimit, baselineLimit)
      player.velocity.subVectors(position, player.start).setY(0)
      if (player.sprint && !restart) {
        const travel = clamp(player.velocity.dot(player.dashDirection), 0, sprintSpeed * fullcourtPace * roleFor(slot).speed * dt)
        player.sprintTravel = Math.min(maxImpactRunup, player.sprintTravel + travel)
        player.sprintImpactTime = sprintImpactWindow
      }
      player.velocity.divideScalar(dt)
      pose(player, slot, dt)
    }
    updateBall(dt)
    if (restart !== null) {
      advanceBaselineInbound(dt)
      return
    }
    const holder = players[state.owner]
    if (holder?.dribble && holder.dribble.time >= holder.dribble.duration) finishDribble(holder)
    ballPath.set(lastBall, ball)
    if (state.flight?.kind === "rebound") catchRebound()
    else contactBall()
    resolveBall()
  }

  return {
    start(names = teams) {
      teamNames = names; scores = [0, 0]; winner = dunkImpact = null; dunkCount = contactCount = 0
      contactImpacts.length = 0
      callout = ""; elapsed = state.nextScreenAt = 0
      inboundTo(0)
    },
    step, passTarget,
    state: () => ({ scores, winner, dunkImpact, contactImpacts, owner: state.owner, attackingTeam: state.attackingTeam, remaining, callout, inbounding: Boolean(restart), looseBall: !restart && state.flight?.kind === "loose", rebounding: state.flight?.kind === "rebound",
      sprinting: players.map((player) => !restart && winner === null && player.sprint > 0),
      gathered: state.owner >= 0 && players[state.owner].gathered,
      dunkReady: state.owner >= 0 && canDunk(state.owner),
      dunkMeter: state.owner >= 0 && canDunk(state.owner)
        ? { ideal: dunkIdeal, limit: dunkTimingLimit, window: dunkWindow(state.owner) } : null,
      quickStopMeter: state.owner >= 0 && players[state.owner].quickStop
        ? { ideal: quickStopIdeal, limit: quickStopLimit, window: quickStopWindow(state.owner,
          Math.hypot(players[state.owner].actor.root.position.x, players[state.owner].actor.root.position.z - basketZ(state.attackingTeam))) } : null,
      charge: state.owner >= 0 ? players[state.owner].charge : 0,
      window: state.owner >= 0 ? shotWindow(state.owner, players[state.owner].actor.root.position.distanceTo(
        target.set(0, 0, basketZ(state.attackingTeam)))) : 0 }),
  }
}
