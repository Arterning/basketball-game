import * as THREE from "three"
import { buildCourt, court, makeBall, makePlayer } from "./court.js"
import { positions, teams, teamOf, heightScaleFor, basketZ } from "./basketball-team-ai.js"
import { poseNodes } from "./basketball-wire.js"

import { createDunkEffects } from "./basketball-dunk-effects.js"

export function createFullcourtScene(engine) {
  const dunkEffects = createDunkEffects(engine)
  const rims = teams.map((_, team) => new THREE.Vector3(0, court.rimY, basketZ(team)))
  const nets = teams.map((_, index) => {
    const half = new THREE.Group()
    half.position.z = index === 0 ? -court.length / 2 : court.length / 2
    half.rotation.y = index * Math.PI
    engine.scene.add(half)
    return { half, net: buildCourt(half, { fullHalf: true, lighting: false }).net }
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
    const actor = makePlayer(engine.scene, false, { opponent: teamOf(slot) === 1, decorate: false })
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
  const previous = new THREE.Vector3()
  const localBall = new THREE.Vector3()
  const localPrevious = new THREE.Vector3()
  let matchId
  let shownDunk = 0

  function frame(snapshot, slot, dt) {
    if (!snapshot || slot < 0) return
    const first = snapshot.matchId !== matchId
    matchId = snapshot.matchId
    const blend = first ? 1 : 1 - Math.exp(-24 * dt)
    actors.forEach((actor, index) => {
      const packed = snapshot.poses[index]
      actor.root.visible = true
      actor.marker.visible = index === slot || index === snapshot.target || index === snapshot.state.owner
      actor.marker.scale.setScalar(index === snapshot.target ? 1.43 : 1)
      actor.root.position.lerp(point.fromArray(packed), blend)
      actor.rig.position.y = THREE.MathUtils.lerp(actor.rig.position.y, packed[3], blend)
      nodes[index].forEach((node, joint) => node.quaternion.slerp(orientation.fromArray(packed, 4 + 4 * joint), blend))
      actor.marker.position.set(actor.root.position.x, 0, actor.root.position.z)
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
    const impact = snapshot.state.dunkImpact
    if (first) shownDunk = impact?.count ?? 0
    else if (impact && impact.count !== shownDunk) {
      shownDunk = impact.count
      dunkEffects.impact(rims[impact.team])
    }
    const side = teamOf(slot) === 0 ? 1 : -1
    const player = actors[slot].root.position
    cameraTarget.set(player.x * 0.54, 10.5, player.z + 9 * side)
    look.set(player.x * 0.54, 0.4, player.z - 3.5 * side)
    cameraPosition.lerp(cameraTarget, first ? 1 : 1 - Math.exp(-6 * dt))
    engine.camera.position.copy(cameraPosition)
    engine.camera.lookAt(look)
    dunkEffects.shakeCamera(engine.camera, dt)
  }
  return { frame }
}
