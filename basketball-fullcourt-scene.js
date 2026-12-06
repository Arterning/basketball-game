import * as THREE from "three"
import { buildCourt, court, makeBall, makePlayer } from "./court.js"
import { positions, teams, teamOf, heightScaleFor, basketZ } from "./basketball-team-ai.js"
import { poseNodes } from "./basketball-wire.js"
import { buildThemedFloor, courtThemes, isCourtTheme } from "./basketball-court-themes.js"
import { createSprintEffects } from "./basketball-sprint-effects.js"
import { createCrowd } from "./basketball-crowd.js"
import { createDunkEffects } from "./basketball-dunk-effects.js"
import { createContactEffects } from "./basketball-contact-effects.js"

export const fullcourtThirdPersonFov = 48

export function createFullcourtScene(engine) {
  const dunkEffects = createDunkEffects(engine)
  const contactEffects = createContactEffects(engine)
  const crowd = createCrowd(engine)
  const sprintEffects = createSprintEffects(engine, 480)
  const rims = teams.map((_, team) => new THREE.Vector3(0, court.rimY, basketZ(team)))
  const nets = teams.map((_, index) => {
    const half = new THREE.Group()
    half.position.z = index === 0 ? -court.length / 2 : court.length / 2
    half.rotation.y = index * Math.PI
    engine.scene.add(half)
    return { half, ...buildCourt(half, { fullHalf: true, lighting: false }) }
  })
  const center = new THREE.Mesh(new THREE.RingGeometry(1.52, 1.57, 64), new THREE.MeshBasicMaterial({ color: "#fff2d8" }))
  center.rotation.x = -Math.PI / 2
  center.position.y = 0.022
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: "#263c48" }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.21
  const key = new THREE.DirectionalLight("#fff0d1", 2.7)
  key.position.set(-6, 13, 7)
  const halfway = new THREE.Mesh(new THREE.PlaneGeometry(court.width, 0.055), center.material)
  halfway.rotation.x = -Math.PI / 2
  halfway.position.y = 0.02
  engine.scene.add(center, halfway, ground, key, new THREE.HemisphereLight("#e9f6ff", "#ab7351", 2.6))

  const actors = Array.from({ length: positions.length * teams.length }, (_, slot) => {
    const actor = makePlayer(engine.scene, false, { opponent: teamOf(slot) === 1, teamJersey: true })
    actor.root.scale.y = heightScaleFor(slot)
    actor.root.visible = actor.marker.visible = false
    return actor
  })
  const ball = makeBall(engine.scene)
  ball.visible = false
  const nodes = actors.map(poseNodes)
  const point = new THREE.Vector3()
  const orientation = new THREE.Quaternion()
  const cameraTarget = new THREE.Vector3()
  const cameraPosition = new THREE.Vector3()
  const look = new THREE.Vector3()
  const forward = new THREE.Vector3()
  const inputDirection = new THREE.Vector2()
  let firstPerson = false
  let cameraChanged = true
  let cameraSlot = -1
  const previous = new THREE.Vector3()
  const localBall = new THREE.Vector3()
  const localPrevious = new THREE.Vector3()
  let matchId
  let matchRoom
  let shownDunk = 0
  let shownContact = 0
  let previousScore = 0

  const themedFloors = new Map()
  let themeName = "default"

  function setTheme(name) {
    if (!isCourtTheme(name) || name === themeName) return
    const previousFloor = themedFloors.get(themeName)
    if (previousFloor) previousFloor.visible = false
    themeName = name
    if (name !== "default" && !themedFloors.has(name)) {
      const anisotropy = engine.renderer?.capabilities.getMaxAnisotropy() ?? 4
      themedFloors.set(name, buildThemedFloor(engine.scene, name, court.width, court.length * 2, anisotropy))
    }
    const floor = themedFloors.get(name)
    if (floor) floor.visible = true
    for (const { paint } of nets) paint.color.set(courtThemes[name].accent ?? "#327984")
  }

  const jerseyNumbers = ["1", "3", "7", "15", "33"]
  let chosenTeams = []
  function setTeams(lineup) {
    if (lineup.every((team, index) => team === chosenTeams[index])) return
    chosenTeams = [...lineup]
    actors.forEach((actor, slot) => {
      const side = teamOf(slot)
      const team = courtThemes[lineup[side]]
      const uniform = team?.uniform
      const number = jerseyNumbers[slot % positions.length]
      if (!uniform) {
        actor.setUniform({ base: side ? "#b63a25" : "#17528e", edging: side ? "#ffbe63" : "#94daed",
          numbers: "#fff5db", number })
        return
      }
      actor.setUniform({ base: side ? "#f5f3ed" : uniform.base,
        edging: side ? uniform.base : uniform.trim, numbers: side ? (uniform.awayNumbers ?? uniform.base) : uniform.numbers,
        wordmark: team.wordmark.split(" ").at(-1), number })
    })
  }
  setTeams(["default", "default"])

  function frame(snapshot, slot, dt, room) {
    if (!snapshot || slot < 0) return
    const first = snapshot.matchId !== matchId || room !== matchRoom
    matchId = snapshot.matchId
    matchRoom = room
    const blend = first ? 1 : 1 - Math.exp(-24 * dt)
    actors.forEach((actor, index) => {
      const packed = snapshot.poses[index]
      actor.root.visible = true
      const hideLocal = firstPerson && index === slot
      actor.head.visible = !hideLocal
      actor.marker.visible = !hideLocal && (index === slot || index === snapshot.target || index === snapshot.state.owner)
      actor.marker.scale.setScalar(index === snapshot.target ? 1.43 : 1)
      actor.root.position.lerp(point.fromArray(packed), blend)
      actor.rig.position.y = THREE.MathUtils.lerp(actor.rig.position.y, packed[3], blend)
      nodes[index].forEach((node, joint) => node.quaternion.slerp(orientation.fromArray(packed, 4 + 4 * joint), blend))
      actor.marker.position.set(actor.root.position.x, 0, actor.root.position.z)
      sprintEffects.update(actor, snapshot.state.sprinting?.[index] ?? false, dt, first)
    })
    previous.copy(ball.position)
    ball.visible = true
    ball.position.lerp(point.fromArray(snapshot.ball), blend)
    if (!first && previous.distanceTo(ball.position) < 3) {
      for (const { half, net } of nets) {
        half.worldToLocal(localPrevious.copy(previous))
        half.worldToLocal(localBall.copy(ball.position))
        net.update(dt, localPrevious, localBall)
      }
    }
    const score = snapshot.state.scores?.reduce((total, points) => total + points, 0) ?? 0
    if (!first && score > previousScore) crowd.scoreReaction()
    previousScore = score
    const impact = snapshot.state.dunkImpact
    if (first) shownDunk = impact?.count ?? 0
    else if (impact && impact.count !== shownDunk) {
      shownDunk = impact.count
      dunkEffects.impact(rims[impact.team], firstPerson ? 0.04 : 0.13)
    }
    const team = teamOf(slot)
    const side = team === 0 ? 1 : -1
    const actor = actors[slot]
    const player = actor.root.position
    const contactImpacts = snapshot.state.contactImpacts ?? []
    if (first) shownContact = contactImpacts.at(-1)?.count ?? 0
    else for (const event of contactImpacts) {
      if (event.count <= shownContact) continue
      shownContact = event.count
      const local = event.attacker === slot || event.defender === slot
      const distance = Math.hypot(player.x - event.position[0], player.z - event.position[2])
      const level = local ? 1 : 0.56 * Math.max(0, 1 - distance / 9)
      contactEffects.impact(event, { level, shakeScale: local ? (firstPerson ? 0.32 : 1) : 0 })
    }
    const snapCamera = first || cameraChanged || slot !== cameraSlot
    if (snapCamera) forward.set(0, 0, -side)
    if (firstPerson) {
      const { attackingTeam, owner } = snapshot.state
      const defending = attackingTeam !== team
      const holder = actors[owner]
      const focus = defending ? holder?.root.position ?? ball.position
        : owner === slot ? rims[team] : ball.position
      const dx = focus.x - player.x
      const dz = focus.z - player.z
      const distance = Math.hypot(dx, dz)
      if (distance > 0.45) forward.set(dx / distance, 0, dz / distance)
      cameraTarget.copy(player).addScaledVector(forward, 0.20)
      cameraTarget.y = player.y + 1.63 * actor.root.scale.y + actor.rig.position.y
      cameraPosition.x = cameraTarget.x
      cameraPosition.z = cameraTarget.z
      cameraPosition.y = THREE.MathUtils.lerp(cameraPosition.y, cameraTarget.y, snapCamera ? 1 : 1 - Math.exp(-16 * dt))
      look.copy(cameraPosition).addScaledVector(forward, 3)
      const aimHeight = defending && holder ? focus.y + 1.3 * holder.root.scale.y : focus.y
      look.y += 3 * THREE.MathUtils.clamp((aimHeight - cameraPosition.y) / Math.max(0.55, distance) * 0.72 - 0.16, -0.35, 1.8)
    } else {
      const portrait = engine.camera.aspect < 0.85
      const focusX = player.x * 0.72
      cameraTarget.set(focusX, portrait ? 8.5 : 6.9, player.z + (portrait ? 10.5 : 8.6) * side)
      look.set(focusX, 0.85, player.z - 3.5 * side)
      cameraPosition.lerp(cameraTarget, snapCamera ? 1 : 1 - Math.exp(-6 * dt))
      forward.set(0, 0, -side)
    }
    engine.camera.position.copy(cameraPosition)
    engine.camera.lookAt(look)
    dunkEffects.shakeCamera(engine.camera, dt)
    contactEffects.shakeCamera(engine.camera, dt)
    cameraChanged = false
    cameraSlot = slot
  }

  function setFirstPerson(enabled) {
    if (enabled === firstPerson) return
    firstPerson = enabled
    cameraChanged = true
    engine.camera.fov = enabled ? 72 : fullcourtThirdPersonFov
    engine.camera.near = enabled ? 0.06 : 0.1
    engine.camera.updateProjectionMatrix()
  }

  function movementFor({ x, y }) {
    return inputDirection.set(-forward.z * x - forward.x * y, forward.x * x - forward.z * y)
  }

  return { frame, setFirstPerson, movementFor, setTheme, setTeams }
}
