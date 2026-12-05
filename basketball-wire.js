export const actions = ["jump", "between", "spin", "sprint", "contact"]

export const heldDribbleActions = ["between", "spin"]

export function poseNodes(actor) {
  return [actor.root, actor.rig, actor.waist, ...actor.arms,
    ...actor.elbows, ...actor.legs, ...actor.knees, ...actor.feet, ...actor.hands]
}

export function packPose(actor, nodes) {
  return [actor.root.position.x, actor.root.position.y, actor.root.position.z,
    actor.rig.position.y, ...nodes.flatMap((node) => node.quaternion.toArray())]
}
