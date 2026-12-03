import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { isCourtTheme } from "./basketball-court-themes.js"

export function openFullcourtRoomStorage(path = process.env.FULLCOURT_ROOMS_FILE ||
    fileURLToPath(new URL("./.fullcourt-rooms.json", import.meta.url))) {
  const records = new Map()
  try {
    const saved = JSON.parse(readFileSync(path, "utf8"))
    for (const room of saved) {
      if (/^[0-9A-F]{6}$/.test(room.code) && /^[0-9a-f]{48}$/.test(room.token) && isCourtTheme(room.theme)) {
        records.set(room.code, room)
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }

  return {
    has: (code) => records.has(code),
    get: (code) => records.get(code),
    save(room) {
      const updated = [...records.values()].filter(({ code }) => code !== room.code)
      updated.push(room)
      writeFileSync(path + ".tmp", JSON.stringify(updated), { mode: 0o600 })
      renameSync(path + ".tmp", path)
      records.set(room.code, room)
    },
  }
}
