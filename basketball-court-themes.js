import * as THREE from "three"

const maple = ["#e6b87f", "#edc491", "#e8bd86", "#e1b47c", "#f0cc98"]
const paleMaple = ["#eac69d", "#efd1ac", "#e8bf93", "#edc8a0", "#f3d6b0"]
const warmMaple = ["#dbaa73", "#e3b67d", "#e9bf8a", "#d6a570", "#edc69a"]

export const courtThemes = {
  default: { label: "默认木地板" },
  lakers: {
    shortName: "湖人", uniform: { base: "#fdb927", trim: "#552583", numbers: "#552583", awayNumbers: "#552583" },
    label: "洛杉矶湖人", wordmark: "LOS ANGELES LAKERS", accent: "#552583",
    text: "#ffc72c", logo: "./assets/lakers-logo.svg", logoSize: 5.2,
    wood: maple,
  },
  celtics: {
    shortName: "凯尔特人", uniform: { base: "#007a33", trim: "#ffffff", numbers: "#ffffff" },
    label: "波士顿凯尔特人", wordmark: "BOSTON CELTICS", accent: "#007a33",
    text: "#ffffff", logo: "./assets/celtics-logo.svg", logoSize: 4.4,
    wood: ["#c89055", "#d5a26b", "#dbac77", "#c99863", "#e0b585"],
    parquet: true,
  },
  warriors: {
    shortName: "勇士", uniform: { base: "#1d428a", trim: "#ffc72c", numbers: "#ffc72c" },
    label: "金州勇士", wordmark: "GOLDEN STATE WARRIORS", accent: "#1d428a",
    text: "#ffc72c", logo: "./assets/warriors-logo.svg", logoSize: 4.6, wood: maple,
  },
  rockets: {
    shortName: "火箭", uniform: { base: "#ce1141", trim: "#151515", numbers: "#ffffff" },
    label: "休斯敦火箭", wordmark: "HOUSTON ROCKETS", accent: "#ce1141", apron: "#151515",
    text: "#ffffff", logo: "./assets/rockets-logo.svg", logoSize: 4.8, wood: warmMaple,
  },
  timberwolves: {
    shortName: "森林狼", uniform: { base: "#0c2340", trim: "#a4c639", numbers: "#ffffff" },
    label: "明尼苏达森林狼", wordmark: "MINNESOTA TIMBERWOLVES", accent: "#236192", apron: "#0c2340",
    text: "#a4c639", logo: "./assets/timberwolves-logo.svg", logoSize: 4.6, wood: paleMaple,
  },
  nuggets: {
    shortName: "掘金", uniform: { base: "#0e2240", trim: "#fec524", numbers: "#fec524" },
    label: "丹佛掘金", wordmark: "DENVER NUGGETS", accent: "#0e2240", apron: "#0e2240",
    text: "#fec524", logo: "./assets/nuggets-logo.svg", logoSize: 4.7, wood: warmMaple,
  },
  mavericks: {
    shortName: "独行侠", uniform: { base: "#00538c", trim: "#bbc4ca", numbers: "#ffffff" },
    label: "达拉斯独行侠", wordmark: "DALLAS MAVERICKS", accent: "#00538c", apron: "#002b5e",
    text: "#edf0f3", logo: "./assets/mavericks-logo.svg", logoSize: 4.9, wood: paleMaple,
  },
  heat: {
    shortName: "热火", uniform: { base: "#101010", trim: "#98002e", numbers: "#ffffff" },
    label: "迈阿密热火", wordmark: "MIAMI HEAT", accent: "#98002e", apron: "#151515",
    text: "#f9a01b", logo: "./assets/heat-logo.svg", logoSize: 5.0, wood: paleMaple,
  },
  pistons: {
    shortName: "活塞", uniform: { base: "#1d42ba", trim: "#c8102e", numbers: "#ffffff" },
    label: "底特律活塞", wordmark: "DETROIT PISTONS", accent: "#c8102e", apron: "#1d42ba",
    text: "#ffffff", logo: "./assets/pistons-logo.svg", logoSize: 4.6, wood: maple,
  },
  bulls: {
    shortName: "公牛", uniform: { base: "#ce1141", trim: "#101010", numbers: "#ffffff" },
    label: "芝加哥公牛", wordmark: "CHICAGO BULLS", accent: "#ce1141",
    text: "#ffffff", logo: "./assets/bulls-logo.svg", logoSize: 4.8, wood: warmMaple,
  },
}

export function isCourtTheme(value) {
  return typeof value === "string" && Object.hasOwn(courtThemes, value)
}

function floorMap(theme, anisotropy) {
  const canvas = document.createElement("canvas")
  canvas.width = 1024
  canvas.height = 2048
  const ctx = canvas.getContext("2d")
  let seed = 7341
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  function board(x, y, width, height, vertical = false) {
    ctx.fillStyle = theme.wood[Math.floor(random() * theme.wood.length)]
    ctx.fillRect(x, y, width, height)
    ctx.fillStyle = "rgba(77,47,25,0.12)"
    ctx.fillRect(x, y, width, 1)
    ctx.fillRect(x, y, 1, height)
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 2 ? "rgba(107,66,31,0.065)" : "rgba(255,243,207,0.14)"
      const offset = random()
      if (vertical) ctx.fillRect(x + offset * width, y + 2, 1, height - 4)
      else ctx.fillRect(x + 2, y + offset * height, width - 4, 1)
    }
  }

  if (theme.parquet) {
    const tile = 128
    for (let row = 0; row < canvas.height / tile; row++) {
      for (let column = 0; column < canvas.width / tile; column++) {
        const x = column * tile
        const y = row * tile
        const vertical = (row + column) % 2 === 0
        for (let strip = 0; strip < 8; strip++) {
          const offset = strip * tile / 8
          if (vertical) board(x + offset, y, tile / 8, tile, true)
          else board(x, y + offset, tile, tile / 8)
        }
        ctx.strokeStyle = "rgba(87,52,24,0.18)"
        ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1)
      }
    }
  } else {
    for (let y = 0; y < canvas.height; y += 16) {
      for (let x = -Math.floor(random() * 230); x < canvas.width;) {
        const width = 118 + Math.floor(random() * 135)
        board(x, y, width, 16)
        x += width
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return texture
}

function wordmarkMap(theme, anisotropy) {
  const canvas = document.createElement("canvas")
  canvas.width = 1024
  canvas.height = 128
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = theme.text
  ctx.font = "900 86px Arial, sans-serif"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(theme.wordmark, 512, 68, 975)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return texture
}

export function buildThemedFloor(scene, name, width, length, anisotropy = 4) {
  const theme = courtThemes[name]
  const group = new THREE.Group()
  const paint = new THREE.MeshStandardMaterial({ color: theme.apron ?? theme.accent, roughness: 0.59 })
  function placePlane(w, d, material, x, y, z, turn = 0) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material)
    plane.rotation.x = -Math.PI / 2
    plane.rotateZ(turn)
    plane.position.set(x, y, z)
    group.add(plane)
  }
  const wood = new THREE.MeshStandardMaterial({ map: floorMap(theme, anisotropy), roughness: 0.53 })
  placePlane(width, length, wood, 0, 0.002, 0)
  const letters = new THREE.MeshBasicMaterial({ map: wordmarkMap(theme, anisotropy), transparent: true, toneMapped: false })
  for (const side of [-1, 1]) {
    placePlane(1.13, length, paint, side * (width / 2 + 0.565), 0.005, 0)
    placePlane(width + 2.26, 1.36, paint, 0, 0.005, side * (length / 2 + 0.68))
    placePlane(9.6, 1.12, letters, 0, 0.012, side * (length / 2 + 0.68), side < 0 ? Math.PI : 0)
  }
  const logo = new THREE.TextureLoader().load(theme.logo)
  logo.colorSpace = THREE.SRGBColorSpace
  logo.anisotropy = anisotropy
  const mark = new THREE.MeshBasicMaterial({ map: logo, transparent: true, alphaTest: 0.08, toneMapped: false })
  const centerLogoSize = theme.logoSize * 1.24
  placePlane(centerLogoSize, centerLogoSize, mark, 0, 0.026, 0, Math.PI / 2)
  scene.add(group)
  return group
}
