import { court } from "./court.js"

export const positions = ["控卫 PG", "分卫 SG", "小前锋 SF", "大前锋 PF", "中锋 C"]
export const teams = ["蓝队", "红队"]
export const fullLength = court.length * 2
export const basketZ = (team) => (team === 0 ? -1 : 1) * (court.length / 2 - court.rimZ)
export const teamOf = (slot) => Math.floor(slot / positions.length)
const lanes = [0, -4.5, 4.5, -2.5, 2]
const lead = [-2, 2.4, 3.2, 4, 5.4]
export const roles = [
  { speed: 1.05, shooting: 0, jump: 0.95 },
  { speed: 1.02, shooting: 0.025, jump: 0.94 },
  { speed: 1.01, shooting: 0.012, jump: 1 },
  { speed: 0.98, shooting: 0, jump: 1.08 },
  { speed: 0.96, shooting: -0.012, jump: 1.15 },
]

export function teamAI(state, player, slot, aim, dt) {
  const { players, owner, ball, attackingTeam, flight } = state
  const team = teamOf(slot)
  const direction = team === 0 ? -1 : 1
  const role = slot % positions.length
  const handler = players[owner]
  const position = player.actor.root.position
  const hoop = basketZ(team)
  const distance = Math.hypot(position.x, position.z - hoop)

  if (owner === slot) {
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
      aim.set(lanes[role] * 0.35, 0, hoop - direction * (role < 3 ? 3.3 : 1.7))
    }
    if (player.heldFor > 0.7 && distance < (role < 3 ? 5.3 : 3.5) && (!pressure || player.heldFor > 2.1)) return "shoot"
    const hasHumanTeammate = players.some((other, index) => teamOf(index) === team && other.human)
    if (player.heldFor > 1.5 && (hasHumanTeammate || (pressure && player.heldFor > 2.4) ||
        (distance < 8 && player.heldFor > 4))) return "pass"
    return
  }
  if (flight?.kind === "pass" && flight.receiver === slot) {
    aim.copy(flight.target)
    return
  }
  if (owner < 0 && (!flight || flight.kind !== "pass")) {
    const target = flight?.kind === "shot" ? flight.target : ball
    const nearest = players.filter((_, index) => teamOf(index) === team)
      .sort((a, b) => a.actor.root.position.distanceToSquared(target) - b.actor.root.position.distanceToSquared(target))
      .slice(0, flight ? 2 : 1)
    if (nearest.includes(player)) {
      aim.copy(target)
      return
    }
  }
  if (attackingTeam === team) {
    const advance = (handler?.actor.root.position.z ?? ball.z) * direction
    const depth = Math.min(Math.abs(hoop) - (role < 3 ? 4.7 : 2), advance + lead[role])
    aim.set(lanes[role] * direction, 0, direction * depth)
    return
  }
  const opponents = players.filter((_, index) => teamOf(index) !== team)
  const threat = handler?.actor.root.position ?? ball
  const defenders = players.filter((_, index) => teamOf(index) === team)
  const ordered = defenders.sort((a, b) => a.actor.root.position.distanceToSquared(threat) - b.actor.root.position.distanceToSquared(threat))
  const primary = ordered[0]
  const primaryRole = defenders.indexOf(primary)
  const holderRole = owner % positions.length
  const mark = !handler ? opponents[role] : primary === player ? handler
    : opponents[role === holderRole ? primaryRole : role]
  const target = mark.actor.root.position
  aim.set(target.x * 0.92, 0, target.z - direction * (mark === handler ? 0.87 : 1.1))
  if (mark === handler && player.cooldown <= 0 && position.distanceTo(target) < 1.12 && Math.random() < dt * 0.95) return "steal"
  if (flight?.kind === "pass" && player.cooldown <= 0 && position.distanceTo(ball) < 1.25) return "steal"
}
