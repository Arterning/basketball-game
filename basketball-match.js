import { applyContactPose, contactImpactAt, knockbackSpeed, contactReach, contactCooldown, fallDuration, shoveDuration } from "./basketball-contact.js"
import { applyDunkGrip, chooseDunkStyle, dunkLabel, dunkReleaseHeight } from "./basketball-dunk-pose.js"
import { applyShotPose, shotBallPosition } from "./basketball-shot-pose.js"
import { dribbleMoves } from "./basketball-dribble.js"
import * as THREE from "three"
import { applyCourtSteps, runSpeed, sprintSpeed, strideRadiansPerMeter } from "./basketball-gait.js"
import { court } from "./court.js"

export function createBasketballMatch({ player, robot, ball, input, humanInputs, practice = false,
  onDunkImpact = () => {}, onContactImpact = () => {} }) {
  const difficulties = {
    easy: { speed: 0.86, shotWindow: 1.25, height: 1, armLength: 1, blockStep: 0, guardGap: 1.02 },
    normal: { speed: 1.18, shotWindow: 1, height: 1, armLength: 1, blockStep: 0, guardGap: 0.91 },
    hard: { speed: 1.76, shotWindow: 0.72, height: 1.23, armLength: 1.28, blockStep: 2.8, guardGap: 0.82 },
  }

  const winningBaskets = 10
  let winner = null
  let attackSeat = 0
  const humanMakes = [0, 0]
  const humanAttempts = [0, 0]
  let callout = ""
  const clockDuration = 12
  const defenderRunSpeed = 5.15
  const bodyRadius = 0.72
  const frontGuardRadius = 0.96
  const maxCharge = 0.94
  const ideal = 0.57
  const quickStopIdeal = 0.40
  const quickStopLimit = 0.68
  const gravity = 10.5
  const layupRange = 1.9
  const dunkGather = 0.12
  const dunkRelease = 0.52
  const dunkDuration = 0.95
  const dunkBlockDelay = { easy: 0.22, normal: 0.14, hard: 0.075 }
  const rim = new THREE.Vector3(0, court.rimY, court.rimZ)
  const move = new THREE.Vector3()
  const dashDirection = new THREE.Vector3()
  const playerVelocity = new THREE.Vector3()
  const robotVelocity = new THREE.Vector3()
  const attackStart = new THREE.Vector3()
  const defenseStart = new THREE.Vector3()
  const moveForward = new THREE.Vector3()
  const moveSide = new THREE.Vector3()
  const betweenFeet = new THREE.Vector3()
  const dribbleHand = new THREE.Vector3()
  const crossoverDuration = 0.18
  const chainActions = ["jump", "sprint", "spin", "between"]
  const stealWindup = 0.32
  const humanStealWindup = 0.15
  const crossoverStealWindup = 0.065
  const stealReachDuration = 0.18
  const palmRadius = 0.055
  const ballRadius = 0.12
  const shotHoldThreshold = 0.17
  const fakeDuration = 0.20
  const waypoint = new THREE.Vector3()
  const toRim = new THREE.Vector3()
  const previousBall = new THREE.Vector3()
  const dunkStartPalms = [new THREE.Vector3(), new THREE.Vector3()]
  const dunkBlockEnd = new THREE.Vector3()
  const dunkPalm = new THREE.Vector3()
  const robotHand = new THREE.Vector3()
  const previousPalm = new THREE.Vector3()
  const previousDribbleBall = new THREE.Vector3()
  const handAim = new THREE.Vector3()
  const dribblePalm = new THREE.Vector3()
  const solePoint = new THREE.Vector3()
  const downArm = new THREE.Vector3(0, -1, 0)
  const reachRotation = new THREE.Quaternion()
  const contactOrigin = new THREE.Vector3()
  const look = new THREE.Vector3()
  const delta = new THREE.Vector3()
  const segment = new THREE.Line3()
  const closest = new THREE.Vector3()

  let phase = "menu"
  let difficulty = difficulties.normal
  let dunkReaction = dunkBlockDelay.normal
  let possession = "player"
  let keepsPossession = false
  let robotMakes = 0
  let playerDefense = null
  let playerDefenseCooldown = 0
  let robotGather = 0
  let robotAttackTime = 0
  let robotBallHand = 0
  let round = 1
  let makes = 0
  let attempts = 0
  let remaining = clockDuration
  let charge = 0
  let quickStop = false
  let airborne = 0
  let fake = 0
  let pickedUpDribble = false
  let stride = 0
  let robotStride = 0
  let dash = 0
  let dashCooldown = 0
  let defend = "guard"
  let defendTime = 0
  let stealEvaded = false
  let stealHand = 0
  let stealReadyAt = stealWindup
  let defendCooldown = 0
  let recovery = 0
  let reactionUntil = 0
  let resultTime = 0
  let shot = null
  let dunk = null
  let dribble = null
  let pendingAction = null
  // Ball sides use the avatar's local coordinates. Facing the hoop, local +X
  // is the player's left when moving toward the far end of the court.
  let ballSide = 1
  let crossover = null
  let idleBallTime = 0
  let lastLateral = 0
  let lastLateralAt = -Infinity
  let bounceStarted = 0
  let chasing = false

  const clamp = THREE.MathUtils.clamp
  const contactStates = [player, robot].map(actor => ({
    actor, knockback: new THREE.Vector3(), cooldown: 0, stagger: 0, fallen: false, fallSpeed: 0,
  }))
  const [playerContact, robotContact] = contactStates
  const contactDirection = new THREE.Vector3()
  let sprintTravel = 0
  let contactCount = 0
  let contactImpact = null
  let practiceSpot = null
  const space = () => practice ? Infinity : Math.hypot(player.root.position.x - robot.root.position.x, player.root.position.z - robot.root.position.z)
  const basketDistance = () => Math.hypot(player.root.position.x, player.root.position.z - court.rimZ)
  function angleDelta(from, to) {
    return THREE.MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI
  }

  function face(actor, x, z) {
    const position = actor.root.position
    actor.root.rotation.y = Math.atan2(x - position.x, z - position.z)
  }

  function prepareRound() {
    for (const contact of contactStates) contact.cooldown = contact.stagger = 0
    sprintTravel = 0
    remaining = clockDuration
    playerDefense = null
    playerDefenseCooldown = robotGather = robotAttackTime = 0
    robotBallHand = round % 2
    fake = 0
    pickedUpDribble = false
    charge = airborne = stride = robotStride = dash = dashCooldown = 0
    quickStop = false
    defendTime = defendCooldown = recovery = reactionUntil = 0
    defend = "guard"
    stealEvaded = false
    dribble = null
    pendingAction = null
    ballSide = 1
    crossover = null
    idleBallTime = 0
    lastLateral = 0
    lastLateralAt = -Infinity
    bounceStarted = 0
    chasing = false
    playerVelocity.set(0, 0, 0)
    robotVelocity.set(0, 0, 0)
    shot = dunk = null
    const x = [0, -2.8, 2.8][(round - 1) % 3]
    const attacker = possession === "player" ? player : robot
    const defender = possession === "player" ? robot : player
    if (practice) attacker.root.position.set(practiceSpot?.x ?? 0, 0, practiceSpot?.z ?? 1.8)
    else attacker.root.position.set(x, 0, 1.8)
    defender.root.position.set(x * 0.72, 0, -0.65)
    face(attacker, 0, court.rimZ)
    face(defender, x, 1.8)
    pose(0)
    if (possession === "player") updateHeldBall(0)
    else updateRobotBall()
    callout = ""
  }

  function startMatch(level = "normal", firstSeat = 0) {
    contactCount = 0
    contactImpact = null
    difficulty = difficulties[level] ?? difficulties.normal
    dunkReaction = dunkBlockDelay[level] ?? dunkBlockDelay.normal
    winner = null
    attackSeat = firstSeat
    humanMakes.fill(0)
    humanAttempts.fill(0)
    robot.rig.scale.y = difficulty.height
    for (const arm of robot.arms) arm.scale.y = difficulty.armLength
    possession = "player"
    makes = robotMakes = attempts = 0
    round = 1
    practiceSpot = null
    prepareRound()
    phase = "play"
  }

  function finishRound(message, made = false) {
    keepsPossession = made
    phase = "result"
    resultTime = practice ? 0.55 : 1.3
    dribble = crossover = pendingAction = null
    charge = fake = 0
    callout = message
  }

  function nextRound() {
    if (practice) {
      round++
      prepareRound()
      phase = "play"
      return
    }
    const results = humanInputs ? humanMakes : [makes, robotMakes]
    winner = results.findIndex((total) => total >= winningBaskets)
    if (winner === -1) {
      winner = null
      if (!keepsPossession) {
        if (humanInputs) attackSeat = 1 - attackSeat
        else possession = possession === "player" ? "robot" : "player"
      }
      round++
      prepareRound()
      phase = "play"
      callout = humanInputs ? "新球权" : possession === "player" ? "你的球权" : "机器人球权 · 注意防守"
      return
    }
    phase = "menu"
    callout = ""
  }

  function finishCrossover(elapsed, interrupted = false) {
    if (!crossover) return
    if (!interrupted || elapsed - crossover.started >= crossoverDuration / 2) ballSide = crossover.toHand
    crossover = null
    bounceStarted = elapsed
  }

  function startDribbleMove(kind, elapsed) {
    finishCrossover(elapsed, true)
    const position = player.root.position
    moveForward.set(-position.x, 0, rim.z - position.z).normalize()
    if (moveForward.lengthSq() === 0) moveForward.z = -1
    moveSide.set(-moveForward.z, 0, moveForward.x)
    const side = ballSide
    const hoopAngle = Math.atan2(moveForward.x, moveForward.z)
    const offset = THREE.MathUtils.euclideanModulo((hoopAngle - player.root.rotation.y) * side, Math.PI * 2)
    const sweep = offset > Math.PI / 2 && offset < Math.PI * 1.5 ? offset : Math.PI * 2
    const { width, ...moveSettings } = dribbleMoves[kind]
    dribble = {
      ...moveSettings, kind, side, time: 0, toHand: -ballSide, sweep, width,
      holdTime: 0, holding: true,
      entryYaw: angleDelta(hoopAngle - side * sweep, player.root.rotation.y),
      startHeight: ball.position.y, reactionDelay: space() < 2.25 ? moveSettings.reactionDelay : 0,
    }
    lastLateral = 0
    lastLateralAt = -Infinity
    dash = 0
    if (kind === "spin" && defend === "steal" && defendTime < 0.43) stealEvaded = true
    callout = kind === "spin" ? "转身护球" : "胯下换手"
  }

  function updateCrossover(elapsed) {
    const lateral = playerVelocity.x
    const direction = Math.abs(lateral) >= 0.85 ? Math.sign(lateral) : 0
    const reversed = direction && lastLateral === -direction && elapsed - lastLateralAt < 0.32
    if (direction) {
      lastLateral = direction
      lastLateralAt = elapsed
    }
    let target = -direction
    if (crossover && elapsed - crossover.started >= crossoverDuration) {
      if (lastLateralAt >= crossover.started) target = -lastLateral
      finishCrossover(elapsed)
    }
    if (!crossover && target && ballSide !== target) {
      crossover = { toHand: target, started: elapsed, height: ball.position.y }
    }

    if (reversed && defend === "guard" && recovery <= 0 && robotVelocity.x * direction < -1.15 && space() < 2.65) {
      recover(0.31)
      callout = "变向晃开防守"
    }
  }

  function advancePlayer(dt, elapsed, action) {
    playerVelocity.set(0, 0, 0)
    if (!dt || charge || pickedUpDribble || playerContact.stagger) return

    if (action === "between" || action === "spin") startDribbleMove(action, elapsed)

    if (dribble) {
      const previous = THREE.MathUtils.smoothstep(dribble.time, 0, dribble.duration)
      const next = THREE.MathUtils.smoothstep(dribble.time + dt, 0, dribble.duration)
      const { kind, extraWidth, maxHold } = dribble
      const previousWidth = dribble.width + extraWidth * dribble.holdTime / maxHold
      dribble.holding &&= input.down(kind)
      if (dribble.holding) dribble.holdTime = Math.min(maxHold, dribble.holdTime + dt)
      const width = dribble.width + extraWidth * dribble.holdTime / maxHold
      const lateralSpeed = (width * next - previousWidth * previous) / dt
      move.copy(moveSide).multiplyScalar(dribble.side * lateralSpeed)
      move.addScaledVector(moveForward, dribble.drive * (next - previous) / dt)
    } else {
      move.set(input.move.x, 0, input.move.y)
      if (action === "sprint") {
        dashDirection.copy(move)
        if (dashDirection.lengthSq() < 0.001) {
          const position = player.root.position
          dashDirection.set(-position.x, 0, rim.z - position.z)
          if (dashDirection.lengthSq() < 0.001) dashDirection.z = -1
        }
        dashDirection.normalize()
        sprintTravel = 0
        dash = 0.29
        dashCooldown = 0.85
      }
      if (dash > 0) move.copy(dashDirection).multiplyScalar(sprintSpeed)
      else move.multiplyScalar(runSpeed)
    }

    playerVelocity.copy(move)
    if (!dribble) updateCrossover(elapsed)
    if (move.lengthSq() < 0.001) return
    player.root.position.addScaledVector(playerVelocity, dt)
    stride += playerVelocity.length() * dt * strideRadiansPerMeter
  }

  function shotContest() {
    if (practice) return 0
    const shooter = player.root.position
    const defender = robot.root.position
    const dx = defender.x - shooter.x
    const dz = defender.z - shooter.z
    const gap = Math.hypot(dx, dz)
    const distance = basketDistance()
    if (gap < 0.001 || distance < 0.001 || gap >= 2.65) return 0

    const forward = (dx * -shooter.x + dz * (court.rimZ - shooter.z)) / distance
    if (forward >= distance) return 0

    const alignment = THREE.MathUtils.smoothstep(forward / gap, 0.35, 0.90)
    const proximity = 1 - THREE.MathUtils.smoothstep(gap, 0.78, 2.65)
    return alignment * proximity
  }

  function timingWindow(contest = shotContest()) {
    const range = clamp(basketDistance() / 11, 0, 1)
    const width = THREE.MathUtils.lerp(0.0775, 0.016, range) * (1 - 0.52 * contest) * difficulty.shotWindow
    return quickStop ? width * 0.48 : width
  }

  function inDunkZone() {
    return basketDistance() <= court.dunkRange && player.root.position.z >= rim.z - court.dunkBackEdge
  }

  function startDunk() {
    if (practice) practiceSpot = player.root.position.clone()
    const origin = player.root.position.clone()
    const direction = origin.clone().sub(rim).setY(0)
    if (direction.lengthSq() < 0.01) direction.set(0, 0, 1)
    const landing = rim.clone().setY(0).addScaledVector(direction.normalize(), 0.30)
    dunk = { origin, landing, time: 0, ballOrigin: ball.position.clone(), grip: new THREE.Vector3(),
      style: chooseDunkStyle(), made: false, block: null }
    phase = "dunk"
    charge = fake = 0
    quickStop = false
    pendingAction = null
    if (humanInputs) humanAttempts[attackSeat]++
    else attempts++
    dash = 0
    callout = dunkLabel(dunk.style)
  }

  function registerBasket(message) {
    if (humanInputs) humanMakes[attackSeat]++
    else if (possession === "player") makes++
    else robotMakes++
    callout = message
  }

  function checkDunkBlock() {
    if (defend !== "block" || defendTime < 0.13 || defendTime > 0.58 || dunk.time < dunkGather) return

    // Stop the contact sweep at the rim plane when the ball is about to score.
    const atRim = dunk.time >= dunkRelease && previousBall.y > rim.y && ball.position.y <= rim.y
    const end = atRim ? (previousBall.y - rim.y) / (previousBall.y - ball.position.y) : 1
    dunkBlockEnd.copy(previousBall).lerp(ball.position, end)
    for (const [index, startPalm] of dunkStartPalms.entries()) {
      getPalm(index, dunkPalm).lerp(startPalm, 1 - end).sub(dunkBlockEnd)
      startPalm.sub(previousBall)
      segment.set(startPalm, dunkPalm)
      const hit = segment.closestPointToPointParameter(contactOrigin, true)
      segment.at(hit, closest)
      if (closest.lengthSq() <= (ballRadius + palmRadius + 0.045) ** 2) {
        ball.position.copy(previousBall).lerp(dunkBlockEnd, hit)
        const side = ball.position.x >= robot.root.position.x ? 1 : -1
        dunk.block = {
          time: dunk.time,
          origin: ball.position.clone(),
          velocity: new THREE.Vector3(2.4 * side, 0.5, 3.8),
        }
        callout = "扣篮被封盖"
        return
      }
    }
  }

  function updateDunk(dt, elapsed) {
    previousBall.copy(ball.position)
    if (!dunk.made && !dunk.block) {
      for (const [index, palm] of dunkStartPalms.entries()) getPalm(index, palm)
    }

    const wasHolding = dunk.time < dunkRelease
    dunk.time += dt
    const approach = THREE.MathUtils.smoothstep(dunk.time, dunkGather, dunkRelease)
    player.root.position.copy(dunk.origin).lerp(dunk.landing, approach)
    face(player, 0, rim.z)
    if (!humanInputs && !dunk.block && !dunk.made && dunk.time >= dunkReaction && dunk.time < dunkRelease &&
        defend === "guard" && defendCooldown <= 0 && space() < 1.42 * difficulty.armLength &&
        Math.hypot(robot.root.position.x, robot.root.position.z - rim.z) < 1.78 * difficulty.armLength) {
      beginDefense("block")
    }
    updateRobot(dt)
    pose(dt, elapsed)

    if (dunk.block) {
      const fall = dunk.time - dunk.block.time
      ball.position.copy(dunk.block.origin).addScaledVector(dunk.block.velocity, fall)
      ball.position.y = Math.max(0.12, ball.position.y - 0.5 * gravity * fall ** 2)
    } else {
      const fall = Math.max(0, dunk.time - dunkRelease)
      if (wasHolding || fall < 0.16) {
        const follow = wasHolding ? 0 : THREE.MathUtils.smoothstep(fall, 0, 0.16)
        applyDunkGrip(player, dunk.style, dunk.ballOrigin, rim, Math.min(1, dunk.time / dunkRelease),
          wasHolding ? dunk.grip : null, follow)
      }
      ball.position.copy(dunk.grip).lerp(rim, THREE.MathUtils.smoothstep(fall, 0, 0.04))
      ball.position.y = Math.max(0.12, dunk.grip.y - 4.9 * fall - 0.5 * gravity * fall ** 2)
    }

    if (!dunk.made && !dunk.block) {
      if (defend === "block" && defendTime >= 0.12 && defendTime <= 0.58) {
        const reach = THREE.MathUtils.smoothstep(defendTime, 0.12, 0.20)
        for (const [index, arm] of robot.arms.entries()) {
          robot.torso.worldToLocal(handAim.copy(ball.position)).sub(arm.position)
          // Keep jumping hands overhead as they track the ball.
          handAim.y = Math.max(0.14, handAim.y)
          reachRotation.setFromUnitVectors(downArm, handAim.normalize())
          arm.quaternion.slerp(reachRotation, reach)
          robot.elbows[index].rotation.x = -0.06
        }
      }
      checkDunkBlock()
      if (!dunk.block && dunk.time >= dunkRelease && ball.position.y <= rim.y) {
        dunk.made = true
        registerBasket(dunkLabel(dunk.style) + "！")
        onDunkImpact()
      }
    }
    if (dunk.time >= dunkDuration && (!dunk.block || ball.position.y <= 0.12)) {
      const made = dunk.made
      const label = dunkLabel(dunk.style)
      dunk = null
      finishRound(made ? label + "！" : "扣篮被封盖", made)
    }
  }

  function shoot() {
    if (practice) practiceSpot = player.root.position.clone()
    const error = charge - (quickStop ? quickStopIdeal : ideal)
    const distance = basketDistance()
    const width = timingWindow()
    const timingError = Math.abs(error) / width
    const miss = timingError <= 1 ? timingError * 0.085 : 0.26 + (timingError - 1) * 0.095
    const target = rim.clone()
    target.x += Math.sign(error) * miss
    target.z += Math.sign(error) * miss * 0.38
    const time = distance < layupRange ? 0.76 : clamp(0.83 + distance * 0.078, 0.94, 1.56)
    if (!humanInputs && defend === "guard" && space() < 1.64 * difficulty.armLength && defendCooldown <= 0) beginDefense("block")
    const position = player.root.position
    const defender = robot.root.position
    toRim.set(-position.x, 0, rim.z - position.z).normalize()
    delta.set(defender.x - position.x, 0, defender.z - position.z)
    const smothered = defend === "block" && defendTime < 0.54 &&
      (!humanInputs || defendTime > 0.10) && delta.length() < 1.28 && toRim.dot(delta.normalize()) > 0.45
    const origin = shotBallPosition(player, 1, 1, new THREE.Vector3())
    const velocity = target.sub(origin).divideScalar(time)
    velocity.y += gravity * time / 2
    shot = { origin, velocity, time: 0, smothered, made: false, blocked: false }
    pendingAction = null
    if (humanInputs) humanAttempts[attackSeat]++
    else attempts++
    phase = "flight"
    airborne = quickStop ? Math.max(0.22, player.root.position.y / 0.8) : 0.48
    callout = timingError <= 1 ? "把握时机！" : error < 0 ? "出手偏早" : "出手偏晚"
    charge = 0
    quickStop = false
  }

  function isProtectingBall() {
    return pickedUpDribble || (!crossover && playerVelocity.lengthSq() <= 0.1)
  }

  function canStealDribble(elapsed) {
    if (charge || fake || dribble) return false
    const angle = player.root.rotation.y
    const x = robot.root.position.x - player.root.position.x
    const z = robot.root.position.z - player.root.position.z
    const defenderSide = x * Math.cos(angle) - z * Math.sin(angle)
    const defenderFront = x * Math.sin(angle) + z * Math.cos(angle)
    if (crossover) {
      const progress = (elapsed - crossover.started) / crossoverDuration
      return defenderFront > 0.28 && progress >= 0.12 && progress <= 0.88
    }

    if (defenderSide * ballSide < 0.18) return false
    if (isProtectingBall()) {
      const ballX = ball.position.x - player.root.position.x
      const ballZ = ball.position.z - player.root.position.z
      // A held ball remains exposed on its own side of the player's body.
      return x * ballX + z * ballZ > 0.58 * Math.hypot(x, z) * Math.hypot(ballX, ballZ)
    }
    const hand = player.hands[ballSide < 0 ? 0 : 1]
    hand.getWorldPosition(dribblePalm)
    return ball.position.y < dribblePalm.y - 0.14
  }

  function getPalmFor(actor, index, target) {
    return actor.hands[index].localToWorld(target.set(0, -0.029, 0))
  }

  function getPalm(index, target) {
    return getPalmFor(robot, index, target)
  }

  function resolveSteal(dt, elapsed) {
    if (defend !== "steal" || defendTime < stealReadyAt) return
    const stealEnd = stealReadyAt + stealReachDuration

    if (dt > 0 && defendTime - dt < stealEnd && canStealDribble(elapsed) && !stealEvaded) {
      // Sweep the palm relative to the moving ball to keep fast contacts between frames.
      getPalm(stealHand, robotHand).sub(ball.position)
      previousPalm.sub(previousDribbleBall)
      robotHand.lerp(previousPalm, clamp((defendTime - stealEnd) / dt, 0, 1))
      previousPalm.lerp(robotHand, clamp((stealReadyAt - defendTime + dt) / dt, 0, 1))
      segment.set(previousPalm, robotHand).closestPointToPoint(contactOrigin, true, closest)
      if (closest.lengthSq() <= (ballRadius + palmRadius + (humanInputs ? 0.025 : 0)) ** 2) {
        recover(0.68)
        finishRound("被抢断")
        return
      }
    }
    if (defendTime >= stealEnd) {
      recover(0.68)
      if (!charge && !fake) {
        callout = stealEvaded ? "转身躲过抢断" : "抢断落空"
      }
    }
  }

  function beginDefense(action) {
    defend = action
    defendTime = 0
    if (action === "steal") {
      stealEvaded = false
      stealReadyAt = crossover ? crossoverStealWindup : humanInputs ? humanStealWindup : stealWindup
      stealHand = getPalm(0, robotHand).distanceToSquared(ball.position) <=
        getPalm(1, previousPalm).distanceToSquared(ball.position) ? 0 : 1
      callout = humanInputs ? "防守方准备抢断" : "机器人准备抢断"
    }
  }

  function recover(seconds) {
    defend = "guard"
    recovery = seconds
    defendCooldown = seconds + 0.45
  }

  function circleBallHandler(dt, target, radius = 0.90) {
    const defender = robot.root.position
    const playerPos = player.root.position
    delta.set(defender.x - playerPos.x, 0, defender.z - playerPos.z)
    const angle = Math.atan2(delta.x, delta.z)
    const speed = 2.25 * difficulty.speed
    const step = clamp(angleDelta(angle, target), -speed * dt / radius, speed * dt / radius)
    const distance = THREE.MathUtils.lerp(delta.length(), radius, 1 - Math.exp(-8 * dt))
    waypoint.set(playerPos.x + Math.sin(angle + step) * distance, defender.y,
      playerPos.z + Math.cos(angle + step) * distance)
    robotVelocity.subVectors(waypoint, defender).divideScalar(dt)
    defender.copy(waypoint)
    chasing = false
  }

  function stepTowardStealBall(position, distance) {
    if (defendTime < stealReadyAt || defendTime > stealReadyAt + stealReachDuration) return
    delta.subVectors(ball.position, position).setY(0)
    const gap = delta.length()
    if (gap > 0.001) position.addScaledVector(delta, Math.min(distance, gap) / gap)
  }

  function guardRadius(attacker, defender, guarding) {
    if (!guarding) return bodyRadius
    const hoopX = rim.x - attacker.x
    const hoopZ = rim.z - attacker.z
    const gapX = defender.x - attacker.x
    const gapZ = defender.z - attacker.z
    const lengths = Math.hypot(hoopX, hoopZ) * Math.hypot(gapX, gapZ)
    if (!lengths) return bodyRadius
    const alignment = (hoopX * gapX + hoopZ * gapZ) / lengths
    return THREE.MathUtils.lerp(bodyRadius, frontGuardRadius, THREE.MathUtils.smoothstep(alignment, 0.05, 0.65))
  }

  function stopAtBody(position, start, obstacle, radius) {
    if (position.x === start.x && position.z === start.z) return
    const startX = start.x - obstacle.x
    const startZ = start.z - obstacle.z
    // Allow existing close contact, but stop movement that deepens it.
    const clearance = Math.min(radius, Math.hypot(startX, startZ) || bodyRadius)
    delta.subVectors(position, obstacle).setY(0)
    if (delta.x * startX + delta.z * startZ < 0) delta.set(startX, 0, startZ)
    else if (delta.lengthSq() >= clearance ** 2) return
    if (delta.lengthSq() < 0.0000001) delta.set(0, 0, 1)
    delta.setLength(clearance)
    position.x = obstacle.x + delta.x
    position.z = obstacle.z + delta.z
  }

  function spreadGuardArms(actor, index, side) {
    actor.arms[index].rotation.set(-0.28, 0, side * 0.96)
    actor.elbows[index].rotation.x = -0.30
  }

  function updateHumanDefender(dt) {
    const controls = humanInputs[1 - attackSeat]
    const position = robot.root.position
    const target = player.root.position
    defendTime += dt
    defendCooldown = Math.max(0, defendCooldown - dt)
    if (defend === "block" && defendTime >= 0.72) recover(0.38)
    if (defend === "steal" && phase !== "play") recover(0.32)
    if (defend === "guard" && !defendCooldown) {
      if (controls.pressed("jump")) beginDefense("block")
      else if (phase === "play" && controls.pressed("between")) beginDefense("steal")
    }

    const speed = defend === "guard" ? defenderRunSpeed : 2.8
    robotVelocity.set(controls.move.x * speed, 0, controls.move.y * speed)
    defenseStart.copy(position)
    position.addScaledVector(robotVelocity, dt)
    if (defend === "steal") stepTowardStealBall(position, 2.6 * dt)
    stopAtBody(position, defenseStart, target, guardRadius(target, position, defend === "guard"))
    position.x = clamp(position.x, -court.width / 2, court.width / 2)
    position.z = clamp(position.z, -court.length / 2, court.length / 2)
    robotVelocity.subVectors(position, defenseStart).setY(0).divideScalar(dt || 1)
    robotStride += robotVelocity.length() * dt * strideRadiansPerMeter
    face(robot, target.x, target.z)
  }

  function updateRobot(dt, elapsed = 0) {
    if (practice || robotContact.stagger) {
      robotVelocity.set(0, 0, 0)
      return
    }
    if (humanInputs) {
      updateHumanDefender(dt)
      return
    }
    const position = robot.root.position
    const playerPos = player.root.position
    defendTime += dt
    defendCooldown -= dt
    recovery -= dt
    if (phase !== "play" && defend === "steal") recover(0.68)
    const oldX = position.x
    const oldZ = position.z
    const holdingStill = phase === "play" && !charge && !fake && !dribble && isProtectingBall()
    idleBallTime = holdingStill ? idleBallTime + dt : 0
    const canTrack = defend === "guard" && recovery <= 0 && elapsed >= reactionUntil
    const windingUp = defend === "steal" && defendTime < stealReadyAt
    if (phase === "play" && (canTrack || windingUp)) {
      if (idleBallTime > 0.95 && dt > 0 && space() < 2.65) {
        circleBallHandler(dt, Math.atan2(ball.position.x - playerPos.x, ball.position.z - playerPos.z) + ballSide * 0.59, 1.06)
      } else {
        toRim.set(-playerPos.x, 0, rim.z - playerPos.z).normalize()
        delta.set(position.x - playerPos.x, 0, position.z - playerPos.z)
        chasing = !windingUp && !charge && delta.dot(toRim) < -0.16 && basketDistance() > 1.35
        const driveSpeed = playerVelocity.dot(toRim)
        waypoint.copy(playerPos).addScaledVector(toRim, chasing ? 2.3 : difficulty.guardGap)
        if (!charge && !fake && !dribble && !crossover && !isProtectingBall()) {
          const shade = 0.24 * difficulty.speed * ballSide
          waypoint.x += Math.cos(player.root.rotation.y) * shade
          waypoint.z -= Math.sin(player.root.rotation.y) * shade
        }
        // Match lateral movement immediately, while correcting toward the line to the hoop.
        delta.subVectors(waypoint, position).setY(0).multiplyScalar(10)
        delta.add(playerVelocity).addScaledVector(toRim, -driveSpeed)
        const limit = (charge ? 2.25 : chasing ? 7.6 : 6.0) * difficulty.speed
        delta.clampLength(0, windingUp ? limit * 0.75 : limit)
        robotVelocity.lerp(delta, 1 - Math.exp(-18 * difficulty.speed * dt))
        position.addScaledVector(robotVelocity, dt)
      }
      if (defend === "guard" && defendCooldown <= 0) {
        const bites = fake > 0.045 && space() < 1.65 * difficulty.armLength
        if (bites || (charge > 0.21 && space() < 1.72 * difficulty.armLength)) {
          beginDefense("block")
          if (bites) callout = "骗起防守！"
        } else if ((!holdingStill || idleBallTime > 0.95) && canStealDribble(elapsed) && space() < 1.24 &&
            Math.hypot(ball.position.x - position.x, ball.position.z - position.z) < 1.45) {
          beginDefense("steal")
        }
      }
    } else {
      chasing = false
      robotVelocity.multiplyScalar(Math.exp(-12 * dt))
    }
    if (defend === "steal") {
      stepTowardStealBall(position, (holdingStill ? 1.1 : 2.2 * difficulty.speed) * dt)
    } else if (defend === "block") {
      if (defendTime >= 0.72) {
        recover(0.48)
      } else if (difficulty.blockStep && defendTime < 0.24) {
        delta.set(playerPos.x - position.x, 0, playerPos.z - position.z)
        const step = Math.min(Math.max(0, delta.length() - 0.92), difficulty.blockStep * dt)
        position.addScaledVector(delta.normalize(), step)
      }
    }

    if (phase === "play") {
      delta.set(position.x - playerPos.x, 0, position.z - playerPos.z)
      const gap = delta.length()
      if (gap < 0.72) {
        if (gap < 0.001) delta.set(0, 0, -1)
        if (holdingStill) position.addScaledVector(delta.normalize(), 0.72 - gap)
        else playerPos.addScaledVector(delta.normalize(), gap - 0.72)
      }
    }
    robotStride += Math.hypot(position.x - oldX, position.z - oldZ) * strideRadiansPerMeter
    face(robot, playerPos.x, playerPos.z)
  }

  function plantStance(actor) {
    const lift = actor.root.position.y
    actor.rig.position.y = 0
    const left = actor.feet[0].localToWorld(solePoint.set(0, -0.070, 0.06)).y
    const right = actor.feet[1].localToWorld(solePoint.set(0, -0.070, 0.06)).y
    const grounded = 1 - THREE.MathUtils.smoothstep(lift, 0, 0.30)
    actor.rig.position.y = (lift - Math.min(left, right)) * grounded
  }

  function shotLift() {
    return charge ? THREE.MathUtils.smoothstep(charge, 0, 0.27)
      : fake ? Math.sin(Math.PI * fake / fakeDuration) : 0
  }

  function pose(dt, elapsed = 0) {
    const running = phase === "play" && playerVelocity.lengthSq() > 0.1
    const shooting = charge > 0 || airborne > 0
    const protecting = !shooting && !fake && !dunk && !dribble && isProtectingBall()
    const progress = dribble ? clamp(dribble.time / dribble.duration, 0, 1) : 0
    const split = dribble?.kind === "between" ? Math.sin(Math.PI * progress) : 0
    const dribblingHand = dribble && progress > 0.45 ? dribble.toHand : ballSide
    const gather = charge > 0 && charge < shotHoldThreshold
    const fakeLift = fake ? Math.sin(Math.PI * fake / fakeDuration)
      : gather ? THREE.MathUtils.smoothstep(charge, 0, shotHoldThreshold) : 0
    const crossProgress = crossover ? clamp((elapsed - crossover.started) / crossoverDuration, 0, 1) : 0
    const crouch = charge ? 1 - THREE.MathUtils.smoothstep(charge, 0.10, 0.29)
      : shooting || dunk ? 0.10 : dribble || crossover ? 1 : running ? 0.80 : 0.65
    airborne = Math.max(0, airborne - dt)
    player.root.position.y = charge
      ? 0.48 * Math.sin(Math.PI * clamp((charge - shotHoldThreshold) / 0.94, 0, 1))
      : airborne * 0.8
    const dunkProgress = dunk ? clamp((dunk.time - dunkGather) / (dunkDuration - dunkGather), 0, 1) : 0
    const dunkLift = Math.sin(Math.PI * dunkProgress)
    if (quickStop && charge) {
      player.root.position.y = 0.70 * Math.sin(Math.PI * clamp((charge - 0.105) / 0.62, 0, 1))
    }
    if (dunk) {
      player.rig.position.y = 0
      player.root.position.y = dunkReleaseHeight(player, rim) * dunkLift
    }
    const playerAngle = player.root.rotation.y
    const lateralDrive = playerVelocity.x * Math.cos(playerAngle) - playerVelocity.z * Math.sin(playerAngle)
    const playerLean = clamp(lateralDrive * -0.039, -0.24, 0.24)
    player.rig.rotation.set(0, 0, 0)
    robot.rig.rotation.set(0, 0, 0)
    player.waist.rotation.y = robot.waist.rotation.y = 0
    player.waist.rotation.x = 0.38 * crouch + 0.09 * fakeLift
    player.waist.rotation.z = crossover
      ? crossover.toHand * Math.sin(crossProgress * Math.PI) * -0.26 : playerLean
    const jumping = defend === "block" && defendTime > 0.12
    const blockLift = dunk ? 1.16 : 0.94
    robot.root.position.y = jumping ? Math.max(0, blockLift * Math.sin(Math.PI * (defendTime - 0.12) / 0.57)) : 0
    const robotAngle = robot.root.rotation.y
    const lateralShuffle = robotVelocity.x * Math.cos(robotAngle) - robotVelocity.z * Math.sin(robotAngle)
    const defenderCrouch = 1 - THREE.MathUtils.smoothstep(robot.root.position.y, 0, 0.24)
    robot.waist.rotation.x = defenderCrouch * (defend === "steal" ? 0.48 : 0.39)
    robot.waist.rotation.z = defenderCrouch * clamp(-lateralShuffle * 0.043, -0.22, 0.22)
    const playerRunning = running && !dunk && !shooting && !fake && !dribble && !crossover && !playerDefense
    const robotRunning = phase === "play" && robotVelocity.lengthSq() > 0.12 &&
      defend === "guard" && !robotGather
    const playerAttacks = possession === "player"
    const runLean = playerRunning && playerAttacks ? THREE.MathUtils.smoothstep(playerVelocity.length(), runSpeed * 0.85, sprintSpeed) * 0.22 : 0
    player.waist.rotation.x += runLean
    if (dunk) player.waist.rotation.set(0, 0, 0)
    if (robotRunning && !playerAttacks) robot.waist.rotation.x += 0.10
    const lowReach = defend === "steal" && isProtectingBall() ? 1 : 0
    const shuffling = robotVelocity.lengthSq() > 0.12
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1
      player.hands[i].rotation.set(0, 0, 0)
      player.arms[i].rotation.y = robot.arms[i].rotation.y = 0
      player.elbows[i].rotation.y = player.elbows[i].rotation.z = 0
      robot.elbows[i].rotation.y = robot.elbows[i].rotation.z = 0
      robot.hands[i].rotation.set(0, 0, 0)
      const step = side * Math.sin(stride)
      const handOnBall = side === dribblingHand
      player.legs[i].rotation.x = -0.73 * crouch + (running ? step * 0.45 : 0.06 * side)
      player.legs[i].rotation.z = side * 0.21 * crouch + (running ? clamp(lateralDrive * 0.027, -0.14, 0.14) : 0)
      player.knees[i].rotation.x = 1.28 * crouch + (running ? Math.max(0, -step) * 0.43 : 0)
      player.arms[i].rotation.x = shooting ? -2.24 : handOnBall ? -0.57 - 0.20 * Math.cos(elapsed * 13) : -0.35 - step * (playerRunning ? 0.39 : 0.22)
      player.arms[i].rotation.z = shooting ? side * 0.06 : side * (handOnBall ? 0.23 : 0.35)
      player.elbows[i].rotation.x = shooting ? -0.40 - 0.20 * (airborne > 0) : handOnBall ? -0.38 : -0.51

      if (protecting && handOnBall) {
        player.arms[i].rotation.x = 0.95
        player.arms[i].rotation.z = side * 0.32
        player.elbows[i].rotation.x = -0.55
      }

      if (pickedUpDribble && !shooting && !fake) {
        player.arms[i].rotation.x = -0.70
        player.arms[i].rotation.z = side * 0.06
        player.elbows[i].rotation.x = -0.69
      }

      if (fake || gather) {
        player.arms[i].rotation.x = -0.45 - fakeLift * 1.85
        player.arms[i].rotation.z = side * 0.08
        player.elbows[i].rotation.x = -0.48 - fakeLift * 0.23
        player.knees[i].rotation.x += fakeLift * 0.32
      }

      if (split > 0) {
        const receiving = side === dribble.toHand
        player.legs[i].rotation.x = -0.52 + split * (receiving ? -0.48 : 0.23)
        player.legs[i].rotation.z = side * (0.23 + 0.15 * split)
        player.knees[i].rotation.x = 1.04 + split * (receiving ? 0.14 : 0.29)
        player.arms[i].rotation.x = receiving ? -0.64 : -0.53
        player.arms[i].rotation.z = side * (0.30 - 0.19 * split)
        player.elbows[i].rotation.x = receiving ? -0.47 : -0.30
      }

      if (crossover) {
        const sending = side === ballSide
        player.arms[i].rotation.x = sending ? -0.71 : -0.84
        player.arms[i].rotation.z = side * (0.23 - Math.sin(crossProgress * Math.PI) * 0.36)
        player.elbows[i].rotation.x = sending ? -0.36 : -0.48
      }

      if (dunk) {
        const raise = THREE.MathUtils.smoothstep(dunk.time, 0.04, dunkRelease - 0.10) *
          (1 - THREE.MathUtils.smoothstep(dunk.time, dunkRelease, dunkDuration - 0.12))
        player.legs[i].rotation.x = -dunkLift * (i === 0 ? 0.78 : 0.32)
        player.knees[i].rotation.x = dunkLift * (i === 0 ? 0.72 : 1.05)
        const slam = THREE.MathUtils.smoothstep(dunk.time, dunkRelease - 0.035, dunkRelease + 0.11)
        player.arms[i].rotation.x = -0.48 - raise * (2.06 - 0.94 * slam)
        player.arms[i].rotation.z = side * (0.18 + 0.17 * raise)
        player.elbows[i].rotation.x = -0.29 - 0.24 * slam
      }

      player.feet[i].rotation.x = -(player.legs[i].rotation.x + player.knees[i].rotation.x)
      player.feet[i].rotation.z = -player.legs[i].rotation.z * 0.75

      const shuffle = shuffling ? Math.sin(robotStride) : 0
      robot.legs[i].rotation.x = -0.13 - 0.69 * defenderCrouch + (chasing ? side * shuffle * 0.48 : 0)
      robot.legs[i].rotation.z = defenderCrouch * (side * 0.35 + (chasing ? 0 : shuffle * 0.14))
      robot.knees[i].rotation.x = 0.23 + defenderCrouch * (1.20 + 0.32 * lowReach + Math.max(0, side * shuffle) * 0.23)
      robot.feet[i].rotation.x = -(robot.legs[i].rotation.x + robot.knees[i].rotation.x)
      robot.feet[i].rotation.z = -robot.legs[i].rotation.z * 0.78
      robot.arms[i].rotation.x = defend === "block" ? (jumping ? -2.42 : -1.1)
        : defend === "steal" ? (defendTime >= stealReadyAt ? -1.37 : -0.58) : -0.35
      if (robotRunning && !playerAttacks && i !== robotBallHand) robot.arms[i].rotation.x -= side * shuffle * 0.38
      robot.arms[i].rotation.z = side * (defend === "block" ? 0.17 : 0.45)
      robot.elbows[i].rotation.x = defend === "block" ? -0.19 : defend === "steal" && defendTime >= stealReadyAt ? -0.15 : -0.52
      if (playerAttacks && defend === "guard") {
        spreadGuardArms(robot, i, side)
      } else if (!playerAttacks && !playerDefense) {
        spreadGuardArms(player, i, side)
      }
    }
    player.rig.position.y = robot.rig.position.y = 0
    if (playerRunning) applyCourtSteps(player, playerVelocity, stride, !playerAttacks, {
      swingArms: true, dribbleHand: playerAttacks ? (ballSide < 0 ? 0 : 1) : -1,
    })
    if (robotRunning) applyCourtSteps(robot, robotVelocity, robotStride, playerAttacks, {
      swingArms: true, dribbleHand: playerAttacks ? -1 : robotBallHand,
    })
    if (playerAttacks && !dunk) {
      if (phase === "flight" && shot && !shot.blocked && shot.time < 0.34) {
        const follow = 1 - THREE.MathUtils.smoothstep(shot.time, 0.18, 0.34)
        applyShotPose(player, follow, follow, follow)
      } else if (charge || fake || pickedUpDribble) applyShotPose(player, shotLift(), 0, 0)
    }
    plantStance(player)
    plantStance(robot)
    for (const contact of contactStates) {
      contact.actor.waist.rotation.x += 0.31 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(contactCooldown - contact.cooldown, 0, 0.20))
      applyContactPose(contact.actor, contact)
    }
    if (defend === "steal" && defendTime >= stealReadyAt) {
      const arm = robot.arms[stealHand]
      robot.torso.worldToLocal(handAim.copy(ball.position)).sub(arm.position).normalize()
      reachRotation.setFromUnitVectors(downArm, handAim)
      arm.quaternion.slerp(reachRotation, THREE.MathUtils.smoothstep(defendTime, stealReadyAt, stealReadyAt + 0.065))
    }
    player.marker.scale.setScalar(dash > 0 && phase === "play" ? 1.22 : 1)
    player.marker.position.set(player.root.position.x, 0, player.root.position.z)
    robot.marker.position.set(robot.root.position.x, 0, robot.root.position.z)
  }

  function updateHeldBall(elapsed) {
    const hand = player.hands[ballSide < 0 ? 0 : 1]
    hand.getWorldPosition(ball.position)
    if (charge || fake || pickedUpDribble) {
      shotBallPosition(player, shotLift(), 0, ball.position)
      return
    }
    if (!dribble && isProtectingBall()) {
      ball.position.y += 0.045
      return
    }
    if (dribble) {
      const progress = clamp(dribble.time / dribble.duration, 0, 1)
      player.hands[dribble.toHand < 0 ? 0 : 1].getWorldPosition(dribbleHand)
      if (dribble.kind === "between") {
        player.feet[0].getWorldPosition(betweenFeet)
        player.feet[1].getWorldPosition(solePoint)
        betweenFeet.lerp(solePoint, 0.5).setY(0.13)
        if (progress < 0.5) {
          ball.position.y = dribble.startHeight
          ball.position.lerp(betweenFeet, progress * 2)
        } else {
          ball.position.copy(betweenFeet).lerp(dribbleHand, progress * 2 - 1)
        }
        return
      }
      ball.position.lerp(dribbleHand, THREE.MathUtils.smoothstep(progress, 0.32, 0.69))
      const yaw = player.root.rotation.y
      const wrap = 0.18 * Math.sin(Math.PI * progress)
      ball.position.x += Math.sin(yaw) * wrap
      ball.position.z += Math.cos(yaw) * wrap
      ball.position.y = progress < 0.5
        ? THREE.MathUtils.lerp(dribble.startHeight, 0.13, progress * 2)
        : THREE.MathUtils.lerp(0.13, dribbleHand.y, progress * 2 - 1)
      return
    }
    if (crossover) {
      const progress = clamp((elapsed - crossover.started) / crossoverDuration, 0, 1)
      player.hands[crossover.toHand < 0 ? 0 : 1].getWorldPosition(dribbleHand)
      ball.position.lerp(dribbleHand, THREE.MathUtils.smoothstep(progress, 0, 1))
      const forward = 0.13 * Math.sin(Math.PI * progress)
      ball.position.x += Math.sin(player.root.rotation.y) * forward
      ball.position.z += Math.cos(player.root.rotation.y) * forward
      ball.position.y = progress < 0.5
        ? THREE.MathUtils.lerp(crossover.height, 0.13, progress * 2)
        : THREE.MathUtils.lerp(0.13, dribbleHand.y, progress * 2 - 1)
    } else {
      const bounce = Math.abs(Math.cos((elapsed - bounceStarted) * 6.8))
      ball.position.y = THREE.MathUtils.lerp(0.13, ball.position.y, bounce)
    }
  }

  function updatePlayerDefense(dt) {
    if (playerContact.stagger) {
      playerVelocity.set(0, 0, 0)
      return
    }
    playerDefenseCooldown = Math.max(0, playerDefenseCooldown - dt)
    if (playerDefense) {
      playerDefense.time += dt
      if (playerDefense.time >= (playerDefense.kind === "block" ? 0.62 : 0.43)) playerDefense = null
    }
    if (!playerDefense && !playerDefenseCooldown) {
      if (input.pressed("jump")) {
        playerDefense = { kind: "block", time: 0 }
        playerDefenseCooldown = 0.83
      } else if (phase === "play" && input.pressed("between")) {
        getPalmFor(player, 0, robotHand)
        getPalmFor(player, 1, dribblePalm)
        const hand = robotHand.distanceToSquared(ball.position) <= dribblePalm.distanceToSquared(ball.position) ? 0 : 1
        playerDefense = { kind: "steal", time: 0, hand }
        playerDefenseCooldown = 0.70
      }
    }

    const position = player.root.position
    const speed = playerDefense ? 2.8 : defenderRunSpeed
    playerVelocity.set(input.move.x * speed, 0, input.move.y * speed)
    defenseStart.copy(position)
    position.addScaledVector(playerVelocity, dt)
    position.x = clamp(position.x, -court.width / 2 + 0.3, court.width / 2 - 0.3)
    position.z = clamp(position.z, -court.length / 2 + 0.3, court.length / 2 - 0.3)
    if (phase === "play") {
      const attacker = robot.root.position
      stopAtBody(position, defenseStart, attacker, guardRadius(attacker, position, !playerDefense))
    }
    playerVelocity.subVectors(position, defenseStart).setY(0).divideScalar(dt || 1)
    stride += playerVelocity.length() * dt * strideRadiansPerMeter
    face(player, robot.root.position.x, robot.root.position.z)
  }

  function poseDefense(dt, elapsed) {
    pose(dt, elapsed)
    if (robotGather > 0) {
      const lift = THREE.MathUtils.smoothstep(robotGather, 0, 0.40)
      const followThrough = phase === "flight" ? Math.max(0, 1 - shot.time / 0.48) : 1
      robot.root.position.y = 0.32 * lift * followThrough
      if (phase === "flight") applyShotPose(robot, followThrough, followThrough, followThrough)
      else applyShotPose(robot, lift, 0, 0)
    }
    if (playerDefense?.kind === "block") {
      const progress = playerDefense.time / 0.62
      player.root.position.y = 0.87 * Math.sin(Math.PI * progress)
      for (let i = 0; i < 2; i++) {
        player.arms[i].rotation.set(-2.63, 0, (i === 0 ? -1 : 1) * 0.16)
        player.elbows[i].rotation.x = -0.13
      }
    } else if (playerDefense?.kind === "steal") {
      const { hand, time } = playerDefense
      const arm = player.arms[hand]
      player.torso.worldToLocal(handAim.copy(ball.position)).sub(arm.position).normalize()
      reachRotation.setFromUnitVectors(downArm, handAim)
      arm.quaternion.slerp(reachRotation, THREE.MathUtils.smoothstep(time, 0.06, 0.18))
      player.elbows[hand].rotation.x = -0.10
    }
  }

  function updateRobotBall(elapsed = 0) {
    if (robotGather > 0) {
      shotBallPosition(robot, THREE.MathUtils.smoothstep(robotGather, 0, 0.40), 0, ball.position)
      return
    }
    robot.hands[robotBallHand].getWorldPosition(ball.position)
    ball.position.y = THREE.MathUtils.lerp(0.13, ball.position.y, Math.abs(Math.cos(elapsed * 8.1)))
  }

  function launchRobotShot() {
    const distance = Math.hypot(robot.root.position.x, robot.root.position.z - rim.z)
    const contest = clamp((1.6 - space()) / 1.1, 0, 1)
    const chance = clamp(0.62 + 0.21 * (difficulty.speed - 1) - 0.34 * contest - 0.042 * (distance - 3), 0.15, 0.94)
    const aim = rim.clone()
    if (Math.random() > chance) aim.x += (round % 2 ? 1 : -1) * (0.24 + Math.random() * 0.45)
    const travel = clamp(0.84 + distance * 0.08, 0.9, 1.48)
    const origin = shotBallPosition(robot, 1, 1, new THREE.Vector3())
    const velocity = aim.sub(origin).divideScalar(travel)
    velocity.y += gravity * travel / 2
    shot = { origin, velocity, time: 0, made: false, blocked: false }
    phase = "flight"
    callout = "机器人出手"
  }

  function updateRobotPossession(dt, elapsed) {
    remaining = Math.max(0, remaining - dt)
    if (!remaining) {
      finishRound("机器人进攻超时")
      return
    }

    previousDribbleBall.copy(ball.position)
    if (playerDefense?.kind === "steal") getPalmFor(player, playerDefense.hand, previousPalm)
    updatePlayerDefense(dt)
    robotAttackTime += dt

    const attacker = robot.root.position
    const defender = player.root.position
    if (robotContact.stagger) {
      poseDefense(dt, elapsed)
      updateRobotBall(elapsed)
      return
    }
    if (robotGather > 0) {
      robotGather += dt
    } else {
      const distance = Math.hypot(attacker.x, attacker.z - rim.z)
      if ((distance < 3.7 && space() > 1.06) || distance < 2.05 ||
          (robotAttackTime > 3.9 && distance < 6.5) || remaining < 1.05) {
        robotGather = Number.EPSILON
        robotVelocity.set(0, 0, 0)
        callout = "机器人准备投篮"
      } else {
        const side = round % 2 ? -1 : 1
        const lane = side * (space() < 1.25 ? 3.7 : 2.25)
        waypoint.set(lane, 0, rim.z + 1.7)
        delta.subVectors(waypoint, attacker).setY(0).normalize()
        robotVelocity.copy(delta).multiplyScalar(3.55 * Math.sqrt(difficulty.speed))
        attackStart.copy(attacker)
        attacker.addScaledVector(robotVelocity, dt)
        stopAtBody(attacker, attackStart, defender, guardRadius(attackStart, defender, !playerDefense))
      }
    }
    attacker.x = clamp(attacker.x, -court.width / 2 + 0.24, court.width / 2 - 0.24)
    attacker.z = clamp(attacker.z, -court.length / 2 + 0.24, court.length / 2 - 0.24)
    if (robotGather === 0) {
      robotVelocity.subVectors(attacker, attackStart).setY(0).divideScalar(dt || 1)
      robotStride += robotVelocity.length() * dt * strideRadiansPerMeter
    }
    chasing = robotGather === 0 && robotVelocity.lengthSq() > 0.1
    face(robot, 0, rim.z)

    poseDefense(dt, elapsed)
    updateRobotBall(elapsed)
    if (playerDefense?.kind === "steal" && playerDefense.time >= 0.14 && playerDefense.time <= 0.36 && robotGather < 0.30) {
      getPalmFor(player, playerDefense.hand, robotHand).sub(ball.position)
      if (playerDefense.time - dt >= 0.14) {
        segment.set(previousPalm.sub(previousDribbleBall), robotHand)
        robotHand.copy(segment.closestPointToPoint(contactOrigin, true, closest))
      }
      if (robotHand.lengthSq() <= (ballRadius + palmRadius + 0.055) ** 2) {
        finishRound("抢断成功！")
        return
      }
    }
    if (robotGather >= 0.47) launchRobotShot()
  }

  function updateFlight(dt) {
    previousBall.copy(ball.position)
    shot.time += dt
    ball.position.copy(shot.origin).addScaledVector(shot.velocity, shot.time)
    ball.position.y -= 0.5 * gravity * shot.time ** 2
    const defendingPlayer = possession === "robot"
    const inReach = defendingPlayer
      ? playerDefense?.kind === "block" && playerDefense.time > 0.12 && playerDefense.time < 0.47
      : defend === "block" && defendTime > 0.14 && defendTime < 0.58
    if (!shot.blocked && !shot.made && shot.time < 0.38 && (shot.smothered || inReach)) {
      segment.set(previousBall, ball.position)
      closest.copy(previousBall)
      const blocker = defendingPlayer ? player : robot
      const touched = shot.smothered || blocker.hands.some((hand) => {
        hand.getWorldPosition(robotHand)
        segment.closestPointToPoint(robotHand, true, closest)
        return closest.distanceTo(robotHand) < (defendingPlayer ? 0.40 : 0.53)
      })
      if (touched) {
        shot.blocked = true
        shot.origin.copy(closest)
        ball.position.copy(closest)
        shot.time = 0
        shot.velocity.set(blocker.root.position.x > ball.position.x ? -2 : 2, 0.8, 1.8)
        callout = defendingPlayer ? "封盖成功！" : "被封盖"
      }
    }

    if (!shot.blocked && !shot.made && previousBall.y > rim.y && ball.position.y <= rim.y) {
      const fraction = (previousBall.y - rim.y) / (previousBall.y - ball.position.y)
      closest.copy(previousBall).lerp(ball.position, fraction)
      if (closest.distanceTo(rim) < 0.119) {
        shot.made = true
        registerBasket(defendingPlayer ? "机器人进球" : "进球！")
      }
    }

    if (ball.position.y <= 0.12) {
      ball.position.y = 0.12
      const made = defendingPlayer ? "机器人进球" : "进球！"
      const miss = defendingPlayer ? "机器人投篮未进" : "投篮未进"
      const block = defendingPlayer ? "封盖成功！" : "被封盖"
      finishRound(shot.made ? made : shot.blocked ? block : miss, shot.made)
    }
  }

  function updateContact(dt) {
    for (const contact of contactStates) {
      contact.cooldown = Math.max(0, contact.cooldown - dt)
      if (!contact.stagger) continue
      const position = contact.actor.root.position
      const step = Math.min(dt, contact.stagger)
      position.addScaledVector(contact.knockback, knockbackSpeed(contact) * step)
      position.x = clamp(position.x, -court.width / 2 + 0.24, court.width / 2 - 0.24)
      position.z = clamp(position.z, -court.length / 2 + 0.24, court.length / 2 - 0.24)
      contact.stagger = Math.max(0, contact.stagger - dt)
    }
  }

  function tryContact(controls, source, target, holding, braced = false) {
    if (!controls.pressed("contact") || source.cooldown || source.stagger || target.stagger || remaining <= 0) return false
    if (holding && (charge || pickedUpDribble || controls.down("jump") || controls.pressed("jump"))) return false
    const knockback = delta.subVectors(target.actor.root.position, source.actor.root.position).setY(0)
    const gap = knockback.length()
    if (gap < 0.001 || gap > contactReach) return false
    contactDirection.set(controls.move.x, 0, controls.move.y)
    const directed = contactDirection.lengthSq() > 0.01
    if (directed && knockback.dot(contactDirection.normalize()) < gap * 0.57) return false

    source.cooldown = contactCooldown
    target.fallen = directed && !braced
    target.stagger = target.fallen ? fallDuration : shoveDuration
    target.fallSpeed = 10.2 + (holding ? 1.45 * sprintTravel : 0)
    target.knockback.copy(knockback).divideScalar(gap)
    contactImpact = contactImpactAt(source.actor, target.actor, target.fallen, ++contactCount)
    onContactImpact(contactImpact)
    if (holding) sprintTravel = 0

    if (target === robotContact) {
      recover(target.stagger)
      robotGather = 0
      robotVelocity.set(0, 0, 0)
    } else {
      charge = fake = dash = 0
      quickStop = false
      dribble = crossover = pendingAction = null
      playerVelocity.set(0, 0, 0)
    }
    callout = target.fallen ? "对抗倒地" : "对抗撞开"
    if (target.fallen && !holding) finishRound("对抗倒地 · 掉球")
    return true
  }

  function takeChainedAction() {
    if (playerContact.stagger) return null
    const pressed = chainActions.find((action) => (!pickedUpDribble || action === "jump") && input.pressed(action))
    if (pressed) pendingAction = pressed
    if (!pendingAction || dribble || dash > 0 || charge || remaining <= 0) return null
    if (pendingAction === "sprint" && dashCooldown > 0) return null

    const action = pendingAction
    pendingAction = null
    // A different move starts a new combination. Only immediate repeats wait.
    if (action !== "sprint") dashCooldown = 0
    return action
  }

  function updatePlay(dt, elapsed) {
    previousDribbleBall.copy(ball.position)
    if (defend === "steal") getPalm(stealHand, previousPalm)
    if (!practice) remaining = Math.max(0, remaining - dt)
    dashCooldown = Math.max(0, dashCooldown - dt)
    dash = Math.max(0, dash - dt)
    if (dash === 0) sprintTravel = 0
    if (fake) {
      fake += dt
      if (fake >= fakeDuration) {
        fake = 0
        bounceStarted = elapsed
      }
    }
    const defenseInput = humanInputs?.[1 - attackSeat]
    if (!playerContact.stagger) {
      tryContact(input, playerContact, robotContact, true,
        defend === "guard" && Boolean(defenseInput?.down("spin")))
    }
    if (defenseInput && defend !== "block") {
      tryContact(defenseInput, robotContact, playerContact, false)
      if (phase !== "play") return
    }
    const action = takeChainedAction()
    const position = player.root.position
    if (humanInputs) attackStart.copy(position)
    advancePlayer(dt, elapsed, action)
    if (humanInputs && playerVelocity.lengthSq() > 0) {
      const defender = robot.root.position
      stride -= playerVelocity.length() * dt * strideRadiansPerMeter
      stopAtBody(position, attackStart, defender, guardRadius(attackStart, defender, defend === "guard"))
      playerVelocity.subVectors(position, attackStart).setY(0).divideScalar(dt || 1)
      stride += playerVelocity.length() * dt * strideRadiansPerMeter
    }
    if (dash > 0) sprintTravel = Math.min(3.6, sprintTravel + playerVelocity.length() * dt)
    const previousYaw = player.root.rotation.y
    face(player, 0, rim.z)
    if (!dribble && !fake && !charge && action !== "jump") {
      const lateral = Math.abs(playerVelocity.x) > 0.35
      const target = lateral ? Math.atan2(playerVelocity.x, playerVelocity.z) : player.root.rotation.y
      player.root.rotation.y = previousYaw + angleDelta(previousYaw, target) * (1 - Math.exp(-21 * dt))
    }
    if (dribble) {
      dribble.time += dt
      if (dribble.reactionDelay && dribble.time >= dribble.duration * dribble.reactionAt) {
        if (defend === "guard" && recovery <= 0) reactionUntil = elapsed + dribble.reactionDelay
        dribble.reactionDelay = 0
      }
      if (dribble.time >= dribble.duration) {
        ballSide = dribble.toHand
        bounceStarted = elapsed
        dribble = null
      } else if (dribble.kind === "spin") {
        const progress = THREE.MathUtils.smoothstep(dribble.time / dribble.duration, 0, 1)
        const hoopAngle = player.root.rotation.y
        player.root.rotation.y -= dribble.side * dribble.sweep * (1 - progress)
        player.root.rotation.y += dribble.entryYaw * (1 - THREE.MathUtils.smoothstep(progress, 0, 0.35))
        if (dribble.sweep > Math.PI * 1.5 && space() < 2.5) {
          const defender = robot.root.position
          const away = Math.atan2(position.x - defender.x, position.z - defender.z)
          const hoopBack = hoopAngle + Math.PI
          const correction = angleDelta(hoopBack, away)
          player.root.rotation.y += clamp(correction, -0.74, 0.74) * Math.sin(progress * Math.PI) ** 4
        }
      }
    }
    if (action === "jump") {
      quickStop = !pickedUpDribble && !inDunkZone() && input.move.lengthSq() > 0.10
      finishCrossover(elapsed, true)
      fake = 0
      charge = Number.EPSILON
    }
    const letGo = input.released("jump") || !input.down("jump")
    if (charge && !letGo) charge += dt
    if (charge && letGo && charge < shotHoldThreshold) {
      fake = 0.06
      quickStop = false
      pickedUpDribble = true
      pendingAction = null
      charge = 0
        if (defend !== "block") callout = "假投 · 已收球"
    } else if (charge >= shotHoldThreshold && remaining > 0 && !pickedUpDribble && inDunkZone()) {
      startDunk()
      return
    }
    updateHeldBall(elapsed)
    updateRobot(dt, elapsed)
    pose(dt, elapsed)
    updateHeldBall(elapsed)
    if (!practice) resolveSteal(dt, elapsed)
    if (phase !== "play") return
    if (Math.abs(position.x) > court.width / 2 || Math.abs(position.z) > court.length / 2) {
      if (practice) practiceSpot = null
      finishRound("出界")
      return
    }
    if (remaining === 0) {
      finishRound("进攻时间到")
      return
    }
    if (charge < shotHoldThreshold) return
    if (letGo || charge >= (quickStop ? quickStopLimit : maxCharge)) shoot()
  }


  function state() {
    const dunkReady = possession === "player" && phase === "play" && !dribble && !pickedUpDribble && inDunkZone()
    const contest = phase === "play" && charge >= shotHoldThreshold ? shotContest() : null
    const limit = quickStop ? quickStopLimit : maxCharge
    const meter = contest === null ? null
      : { width: timingWindow(contest) / limit, ideal: (quickStop ? quickStopIdeal : ideal) / limit,
          progress: Math.min(1, charge / limit), quickStop, layup: basketDistance() < layupRange,
          contested: contest >= 0.18 }
    return {
      phase, round, possession, attackSeat, winner, remaining, callout, dunkReady, meter, contactImpact,
      sprinting: phase === "play" && dash > 0,
      scores: humanInputs ? humanMakes.slice() : [makes, robotMakes],
      attempts: humanInputs ? humanAttempts.slice() : [attempts, 0],
    }
  }

  function step(dt, elapsed) {
    if (humanInputs) input = humanInputs[attackSeat]
    updateContact(dt)
    if (phase === "play") {
      if (possession === "player") updatePlay(dt, elapsed)
      else {
        if (playerDefense?.kind !== "block") tryContact(input, playerContact, robotContact, false)
        if (phase === "play") updateRobotPossession(dt, elapsed)
      }
    } else if (phase === "dunk") updateDunk(dt, elapsed)
    else if (phase === "flight") {
      if (possession === "player") {
        updateRobot(dt)
        pose(dt)
      } else {
        updatePlayerDefense(dt)
        poseDefense(dt, elapsed)
      }
      updateFlight(dt)
    } else if (phase === "result") {
      pose(dt)
      resultTime -= dt
      if (resultTime <= 0) nextRound()
    }
  }

  prepareRound()
  return { startMatch, step, state }
}
