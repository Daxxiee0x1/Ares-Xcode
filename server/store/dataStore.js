import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BERKAS_AWAL } from '../../src/data/berkas.js'
import { KONTRIBUTOR_LIST } from '../../src/data/proyek.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '../..')
const DEFAULT_DB_PATH = path.resolve(__dirname, '../data/db.json')

export const DEFAULT_SETTINGS = {
  ukuranEditor: 14,
  langkahUkuran: 1,
  riwayatUkuran: [14],
  tema: 'system',
}

const DEFAULT_TASKS = [
  {
    id: 'tugas-1',
    teks: 'Tulis PRD Ares Xcode',
    selesai: true,
    prioritas: 'sedang',
    createdAt: '2026-11-12T08:00:00.000Z',
    updatedAt: '2026-11-12T08:00:00.000Z',
  },
  {
    id: 'tugas-2',
    teks: 'Rancang mockup layout',
    selesai: true,
    prioritas: 'tinggi',
    createdAt: '2026-11-13T09:00:00.000Z',
    updatedAt: '2026-11-13T09:00:00.000Z',
  },
  {
    id: 'tugas-3',
    teks: 'Siapkan video demo hooks',
    selesai: false,
    prioritas: 'sedang',
    createdAt: '2026-11-15T10:00:00.000Z',
    updatedAt: '2026-11-15T10:00:00.000Z',
  },
]

function loadInitialCommits() {
  const commits = []
  for (const kontributor of KONTRIBUTOR_LIST) {
    const filePath = path.join(PROJECT_ROOT, 'public', 'data', `commits-${kontributor.id}.json`)
    if (!fs.existsSync(filePath)) continue
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      if (!Array.isArray(parsed.commit)) continue
      for (const item of parsed.commit) {
        commits.push({
          hash: item.hash,
          contributorId: kontributor.id,
          tanggal: item.tanggal,
          pesan: item.pesan,
          deskripsi: item.deskripsi,
        })
      }
    } catch {
      // Skip unreadable seed file instead of blocking server boot.
    }
  }
  return commits
}

function buildSeedState() {
  const now = new Date().toISOString()
  return {
    files: BERKAS_AWAL.map((item) => ({
      nama: item.nama,
      bahasa: item.bahasa,
      ringkasan: item.ringkasan,
      kode: item.kode,
      bawaan: true,
      updatedAt: now,
    })),
    tasks: DEFAULT_TASKS.map((t) => ({ ...t })),
    contributors: KONTRIBUTOR_LIST.map((k) => ({ ...k })),
    commits: loadInitialCommits(),
    settings: { ...DEFAULT_SETTINGS, riwayatUkuran: [...DEFAULT_SETTINGS.riwayatUkuran] },
  }
}

export function createDataStore({ filePath = DEFAULT_DB_PATH, inMemory = false } = {}) {
  let state = loadState()

  function loadState() {
    if (!inMemory && fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        if (parsed && Array.isArray(parsed.files) && Array.isArray(parsed.tasks)) {
          return parsed
        }
      } catch {
        // Fall back to clean seed if persisted file is corrupted.
      }
    }
    const seeded = buildSeedState()
    persist(seeded)
    return seeded
  }

  function persist(nextState = state) {
    if (inMemory) return
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`
    fs.writeFileSync(tmpPath, `${JSON.stringify(nextState, null, 2)}\n`, 'utf8')
    fs.renameSync(tmpPath, filePath)
  }

  function getDefaultFile(nama) {
    return BERKAS_AWAL.find((item) => item.nama === nama) || null
  }

  return {
    getState() {
      return state
    },
    save() {
      persist(state)
    },
    resetAll() {
      state = buildSeedState()
      persist(state)
      return state
    },
    getDefaultFile,
    stats() {
      return {
        files: state.files.length,
        tasks: state.tasks.length,
        contributors: state.contributors.length,
        commits: state.commits.length,
      }
    },
  }
}
