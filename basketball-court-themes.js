import * as THREE from "three"

export const courtThemes = {
  default: { label: "默认木地板" },
  lakers: {
    label: "洛杉矶湖人", wordmark: "LOS ANGELES LAKERS", accent: "#552583",
    text: "#ffc72c", logo: "./assets/lakers-logo.svg", logoSize: 5.2,
    wood: ["#e6b87f", "#edc491", "#e8bd86", "#e1b47c", "#f0cc98"],
  },
  celtics: {
    label: "波士顿凯尔特人", wordmark: "BOSTON CELTICS", accent: "#007a33",
    text: "#ffffff", logo: "./assets/celtics-logo.svg", logoSize: 4.4,
    wood: ["#c89055", "#d5a26b", "#dbac77", "#c99863", "#e0b585"],
    parquet: true,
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
  const paint = new THREE.MeshStandardMaterial({ color: theme.accent, roughness: 0.59 })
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
  placePlane(theme.logoSize, theme.logoSize, mark, 0, 0.026, 0, Math.PI / 2)
  scene.add(group)
  return group
}
