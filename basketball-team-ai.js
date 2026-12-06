import { Vector3 } from "three"
import { court } from "./court.js"

export const positions = ["控卫 PG", "分卫 SG", "小前锋 SF", "大前锋 PF", "中锋 C"]
export const teams = ["蓝队", "红队"]
export const fullLength = court.length * 2
export const basketZ = (team) => (team === 0 ? -1 : 1) * (court.length / 2 - court.rimZ)
export function inFullcourtDunkZone(position, team) {
  const offset = position.z - basketZ(team)
  return Math.hypot(position.x, offset) <= court.dunkRange &&
    offset * (team === 0 ? 1 : -1) >= -court.dunkBackEdge
}

export const teamOf = (slot) => Math.floor(slot / positions.length)
const lanes = [0, -4.5, 4.5, -2.5, 2]
const attackDepth = [3.4, 6.4, 7.2, 9.1, 10.8]
const defenseDepth = [2.8, 5.3, 5.9, 8.3, 10.2]

export function formationSpot(team, role, attacking) {
  const direction = team === 0 ? -1 : 1
  return {
    x: lanes[role] * direction,
    z: direction * (attacking ? attackDepth[role] : -defenseDepth[role]),
  }
}
export const roles = [
  { height: 185, speed: 1.12, shooting: 0, jump: 0.95, botAccuracy: [0.70, 0.47, 0.32] },
  { height: 193, speed: 1.07, shooting: 0.025, jump: 0.94, botAccuracy: [0.72, 0.53, 0.39] },
  { height: 201, speed: 1.02, shooting: 0.012, jump: 1, botAccuracy: [0.75, 0.48, 0.30] },
  { height: 207, speed: 0.96, shooting: 0, jump: 1.08, botAccuracy: [0.80, 0.42, 0.22] },
  { height: 214, speed: 0.90, shooting: -0.012, jump: 1.15, botAccuracy: [0.84, 0.35, 0.15] },
]

export const roleFor = (slot) => roles[slot % positions.length]
export const heightScaleFor = (slot) => roleFor(slot).height / 175

const threePointAttemptRates = [2.4, 3.4, 2.7, 1.0, 0.45]
const threePointPlayChances = [0.35, 0.48, 0.37, 0.16, 0.08]

export function inBotThreePointRange(distance) {
  return distance > court.arc + 0.12 && distance <= court.arc + 1.3
}

export function nearestDefenderGap(players, slot) {
  const position = players[slot].actor.root.position
  const team = teamOf(slot)
  let gap = Infinity
  for (const [index, opponent] of players.entries()) {
    if (teamOf(index) === team || (opponent.fallen && opponent.stagger)) continue
    const defender = opponent.actor.root.position
    gap = Math.min(gap, Math.hypot(defender.x - position.x, defender.z - position.z))
  }
  return gap
}

export function botShotChance(slot, distance, defenderGap) {
  const [close, mid, arc] = roleFor(slot).botAccuracy
  const range = Math.max(0, distance - court.dunkRange)
  const midRange = 4 - court.dunkRange
  const arcRange = court.arc - 4
  let accuracy
  if (range <= midRange) accuracy = close + (mid - close) * range / midRange
  else if (range <= midRange + arcRange) accuracy = mid + (arc - mid) * (range - midRange) / arcRange
  else accuracy = arc * Math.exp(-0.40 * (distance - court.arc))
  const contest = Math.max(0, Math.min(1, (1.9 - defenderGap) / 1.15))
  return accuracy * (1 - contest * 0.46)
}

export function dunkPressure(players, slot) {
  const shooter = players[slot].actor.root.position
  const team = teamOf(slot)
  let pressure = 0
  for (const [index, defender] of players.entries()) {
    if (teamOf(index) === team || (defender.fallen && defender.stagger)) continue
    const position = defender.actor.root.position
    const gap = Math.hypot(position.x - shooter.x, position.z - shooter.z)
    pressure += Math.max(0, Math.min(1, (2.1 - gap) / 1.25))
  }
  return pressure
}

export function updatePickAndRoll(state, dt, elapsed) {
  const { players, owner } = state
  const handler = players[owner]
  const play = state.pickAndRoll
  if (!handler || (play && play.handler !== owner)) {
    state.pickAndRoll = null
    return
  }

  const team = teamOf(owner)
  const forward = team === 0 ? -1 : 1
  const hoop = basketZ(team)
  const position = handler.actor.root.position
  const range = Math.hypot(position.x, position.z - hoop)
  if (play) {
    const screener = players[play.screener]
    if (screener.human || screener.stagger || screener.jump || handler.stagger ||
        handler.charge || handler.gathered || elapsed >= play.expires) {
      state.pickAndRoll = null
      return
    }
    if (play.phase === "roll") return
    const defender = players[play.defender].actor.root.position
    if (play.phase === "approach") {
      if (Math.hypot(defender.x - position.x, defender.z - position.z) > 2.8) {
        state.pickAndRoll = null
        return
      }
      const x = Math.max(-5.9, Math.min(5.9, defender.x + play.side * 0.77))
      play.spot.lerp(play.target.set(x, 0, defender.z - forward * 0.18), Math.min(1, dt * 8))
      if (screener.actor.root.position.distanceToSquared(play.spot) < 0.24 ** 2) {
        play.phase = "screen"
        play.plantedAt = elapsed
        play.expires = elapsed + 1.05
      }
    } else if ((elapsed - play.plantedAt > 0.18 && (position.z - play.spot.z) * forward > 0.48) ||
        elapsed - play.plantedAt > 0.95) {
      play.phase = "roll"
      play.expires = elapsed + 1.4
    }
    return
  }

  if (elapsed < state.nextScreenAt || handler.heldFor < 0.25 || handler.charge || handler.gathered ||
      handler.stagger || handler.sprint || range < 3.6 || range > 9 || position.z * forward < 2.8) return
  let defender = -1
  let defenderGap = 2.25
  for (const [index, opponent] of players.entries()) {
    if (teamOf(index) === team || opponent.stagger || opponent.jump) continue
    const other = opponent.actor.root.position
    const gap = Math.hypot(other.x - position.x, other.z - position.z)
    if (gap < defenderGap && (other.z - position.z) * forward > -0.65) {
      defender = index
      defenderGap = gap
    }
  }
  if (defender < 0) return

  let screener = -1
  let screenerGap = 5.5
  const mark = players[defender].actor.root.position
  for (const [index, teammate] of players.entries()) {
    if (index === owner || teamOf(index) !== team || index % positions.length < 3 ||
        teammate.human || teammate.stagger || teammate.jump || teammate.shotFollow) continue
    const gap = teammate.actor.root.position.distanceTo(mark)
    if (gap < screenerGap) {
      screener = index
      screenerGap = gap
    }
  }
  if (screener < 0) return
  const side = Math.abs(position.x) > 4 ? -Math.sign(position.x)
    : Math.sign(players[screener].actor.root.position.x - mark.x) || 1
  state.pickAndRoll = { handler: owner, screener, defender, side, phase: "approach",
    spot: new Vector3(mark.x + side * 0.77, 0, mark.z - forward * 0.18),
    target: new Vector3(), expires: elapsed + 2.9 }
  state.nextScreenAt = elapsed + 5
}

export function teamAI(state, player, slot, aim, dt, elapsed) {
  const { players, owner, ball, attackingTeam, flight } = state
  const team = teamOf(slot)
  const direction = team === 0 ? -1 : 1
  const role = slot % positions.length
  const handler = players[owner]
  const position = player.actor.root.position
  const hoop = basketZ(team)
  const distance = Math.hypot(position.x, position.z - hoop)
  const play = state.pickAndRoll

  if (owner === slot) {
    if (inFullcourtDunkZone(position, team)) {
      aim.copy(position)
      if (player.heldFor > 0.24 && dunkPressure(players, slot) < 1.45) return "dunk"
      if (player.heldFor > 0.72) return "shoot"
      if (player.heldFor > 0.34) return "pass"
      return
    }
    if (play?.handler === slot && play.phase !== "roll") {
      const x = play.spot.x + play.side * 1.05
      const pastScreen = Math.abs(position.x - x) < 0.78
      aim.set(x, 0, play.spot.z + direction * (play.phase === "screen" && pastScreen ? 1.9 : -0.77))
      return
    }
    player.botPlansThree ??= Math.random() < threePointPlayChances[role]
    const approachingThree = player.botPlansThree && player.heldFor < 3.4 && distance > court.arc - 0.7
    if (player.heldFor > 0.33 && inBotThreePointRange(distance)) {
      const gap = nearestDefenderGap(players, slot)
      const openness = Math.max(0, Math.min(1, (gap - 0.55) / 1.5))
      const rate = threePointAttemptRates[role] * openness
      if ((approachingThree && gap > 0.72) || (rate > 0 && Math.random() < 1 - Math.exp(-rate * dt))) {
        aim.copy(position)
        return "shoot"
      }
    }
    if (approachingThree) {
      const side = Math.sign(lanes[role] * direction || position.x || direction)
      const x = side * 3.2
      aim.set(x, 0, hoop - direction * Math.sqrt((court.arc + 0.55) ** 2 - x ** 2))
      return
    }
    const obstacle = players.find((other, index) => {
      const defender = other.actor.root.position
      return teamOf(index) !== team && Math.abs(defender.x - position.x) < 0.9 &&
        Math.abs(defender.z - position.z) < 1.5 && direction * (defender.z - position.z) > -0.18
    })
    const pressure = Boolean(obstacle)
    if (pressure) {
      const escape = player.escape ?? (position.x * direction > 2 ? -1 : 1) * direction
      player.escape = escape
      aim.set(position.x + escape * 2.4, 0, position.z + direction * 0.55)
    } else {
      player.escape = null
      aim.set(lanes[role] * 0.35, 0, hoop - direction * (role < 3 ? 3.3 : 1.05))
    }
    if (player.heldFor > 0.7 && distance < (role < 3 ? 5.3 : pressure ? 3 : 1.45) && (!pressure || player.heldFor > 2.1)) return "shoot"
    const hasHumanTeammate = players.some((other, index) => teamOf(index) === team && other.human)
    const openWing = player.heldFor > 0.9 && distance < 9 && players.some((other, index) => {
      if (index === slot || teamOf(index) !== team) return false
      const spot = other.actor.root.position
      const range = Math.hypot(spot.x, spot.z - hoop)
      return inBotThreePointRange(range) && nearestDefenderGap(players, index) > 1.65
    })
    if (openWing && Math.random() < 1 - Math.exp(-1.45 * dt)) return "pass"
    if (player.heldFor > 1.5 && (hasHumanTeammate || (pressure && player.heldFor > 2.4) ||
        (distance < 8 && player.heldFor > 4))) return "pass"
    return
  }
  const dunk = flight?.kind === "dunk" ? flight : null
  if (team !== attackingTeam && (dunk || (handler && inFullcourtDunkZone(handler.actor.root.position, attackingTeam)))) {
    const rim = basketZ(attackingTeam)
    const helpers = players.filter((other, index) => teamOf(index) === team && !other.human)
      .map((other) => ({ other, gap: Math.hypot(other.actor.root.position.x, other.actor.root.position.z - rim) }))
      .filter(({ gap }) => gap < 4.3).sort((a, b) => a.gap - b.gap).slice(0, 3)
    const help = helpers.findIndex(({ other }) => other === player)
    if (help >= 0) {
      const x = help === 0 ? 0 : Math.sign(position.x || (help === 1 ? -1 : 1)) * 0.76
      aim.set(x, 0, rim + direction * (help === 0 ? 0.78 : 0.46))
      const gap = Math.hypot(position.x - ball.x, position.z - ball.z)
      if (dunk && dunk.time >= 0.045 && dunk.time < 0.29 && gap < 1.55 && !player.cooldown) return "block"
      return
    }
  }
  if (team !== attackingTeam && (handler?.charge > 0 || handler?.fake > 0 || flight?.kind === "shot")) {
    const shot = flight?.kind === "shot" ? flight : null
    const origin = shot?.origin ?? handler.actor.root.position
    const dx = (shot?.target.x ?? 0) - origin.x
    const dz = (shot?.target.z ?? basketZ(attackingTeam)) - origin.z
    const distance = Math.hypot(dx, dz)
    if (distance > 0.2 && (!shot || shot.time < 0.06)) {
      const forward = ((position.x - origin.x) * dx + (position.z - origin.z) * dz) / distance
      const reach = Math.max(0.76, Math.min(1.4, forward))
      aim.set(origin.x + dx / distance * reach, 0, origin.z + dz / distance * reach)
      const gap = Math.hypot(position.x - aim.x, position.z - aim.z)
      if (gap < 0.95 && forward > 0.2) {
        if (!player.cooldown && (shot || handler.charge >= 0.43 || (handler.fake > 0.18 && gap < 0.62))) return "block"
        return
      }
    }
  }
  if (flight?.kind === "pass" && flight.receiver === slot) {
    aim.copy(flight.target)
    return
  }
  if (!flight && play?.screener === slot && play.handler === owner) {
    if (play.phase === "roll") {
      aim.set(play.side * 0.95, 0, hoop - direction * 0.95)
      return
    }
    aim.copy(play.phase === "screen" ? position : play.spot)
    return
  }
  if (owner < 0 && (!flight || flight.kind === "loose" || flight.kind === "shot" || flight.kind === "rebound")) {
    const target = flight?.kind === "shot" ? flight.target : ball
    const nearest = players.filter((_, index) => teamOf(index) === team)
      .sort((a, b) => a.actor.root.position.distanceToSquared(target) - b.actor.root.position.distanceToSquared(target))
      .slice(0, flight ? 2 : 1)
    if (nearest.includes(player)) {
      aim.copy(target)
      if (flight?.kind === "rebound" && !flight.settled) {
        aim.addScaledVector(flight.velocity, 0.17)
        if (ball.y > 1.45 && ball.y < 3.3 && flight.velocity.y < 0 &&
            Math.hypot(position.x - aim.x, position.z - aim.z) < 1.1 && !player.cooldown) return "rebound"
      }
      return
    }
  }
  const threat = handler?.actor.root.position ?? ball
  const progress = threat.z * direction
  if (attackingTeam === team) {
    const spot = formationSpot(team, role, true)
    const motion = progress > 1 ? Math.sin(elapsed * 1.5 + role * 1.9) : 0
    const x = spot.x + motion * (role === 0 ? 1.55 : 0.85)
    if (progress > 1 && (role === 1 || role === 2)) {
      const radius = court.arc + 0.45 + 0.18 * motion
      aim.set(x, 0, hoop - direction * Math.sqrt(radius ** 2 - x ** 2))
      return
    }
    const depth = attackDepth[role] + motion * (role < 3 ? 0.85 : 1.25)
    aim.set(x, 0, direction * depth)
    return
  }

  const spot = formationSpot(team, role, false)
  const enteredHalf = progress < -0.15
  if (handler && progress >= -2.8) {
    // Keep the matchup through midcourt so a single defender picks up the ball.
    const matchup = players[team * positions.length + owner % positions.length]
    if (player === matchup) {
      aim.set(threat.x, 0, threat.z - direction * 0.88)
      if (player.cooldown <= 0 && position.distanceTo(threat) < 1.12 && Math.random() < dt * 0.95) return "steal"
      return "press"
    }
  } else if (enteredHalf && handler) {
    const defenders = players.filter((other, index) => teamOf(index) === team && !other.human)
    const primary = defenders.reduce((nearest, other) => !nearest ||
      other.actor.root.position.distanceToSquared(threat) < nearest.actor.root.position.distanceToSquared(threat) ? other : nearest, null)
    if (primary === player) {
      aim.set(threat.x, 0, direction * Math.min(-0.6, progress - 0.87))
      if (player.cooldown <= 0 && position.distanceTo(threat) < 1.12 && Math.random() < dt * 0.95) return "steal"
      return
    }
  }
  const shift = enteredHalf ? Math.max(-1.5, Math.min(1.5, threat.x * 0.26)) : 0
  aim.set(spot.x + shift, 0, spot.z)
  if (flight?.kind === "pass" && ball.z * direction < 0 && player.cooldown <= 0 && position.distanceTo(ball) < 1.25) return "steal"
}
