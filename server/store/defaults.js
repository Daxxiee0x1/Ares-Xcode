import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BERKAS_AWAL } from '../../src/data/berkas.js'
import { KONTRIBUTOR_LIST } from '../../src/data/proyek.js'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export const DEFAULT_SETTINGS = {
  ukuranEditor: 14,
  langkahUkuran: 1,
  riwayatUkuran: [14],
  tema: 'system',
}

export const DEFAULT_TASKS = [
  { id: 'tugas-1', teks: 'Tulis PRD Ares Xcode', selesai: true, prioritas: 'sedang', createdAt: '2026-11-12T08:00:00.000Z' },
  { id: 'tugas-2', teks: 'Rancang mockup layout', selesai: true, prioritas: 'tinggi', createdAt: '2026-11-13T09:00:00.000Z' },
  { id: 'tugas-3', teks: 'Siapkan video demo hooks', selesai: false, prioritas: 'sedang', createdAt: '2026-11-15T10:00:00.000Z' },
]

export function getDefaultFile(nama) {
  return BERKAS_AWAL.find((berkas) => berkas.nama === nama) ?? null
}

export function listDefaultFiles() {
  return BERKAS_AWAL
}

export function listDefaultContributors() {
  return KONTRIBUTOR_LIST
}

export function listDefaultCommits() {
  const commits = []
  for (const kontributor of KONTRIBUTOR_LIST) {
    const filePath = path.join(PROJECT_ROOT, 'public', 'data', `commits-${kontributor.id}.json`)
    if (!fs.existsSync(filePath)) continue
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (!Array.isArray(parsed.commit)) continue
    for (const entry of parsed.commit) {
      commits.push({
        hash: entry.hash.toLowerCase(),
        contributorId: kontributor.id,
        tanggal: entry.tanggal,
        pesan: entry.pesan,
        deskripsi: entry.deskripsi ?? '',
      })
    }
  }
  return commits
}
