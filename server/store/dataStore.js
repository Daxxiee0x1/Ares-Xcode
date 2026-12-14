import pg from 'pg'
import { readDatabaseEnv } from '../env.js'
import { DEFAULT_SETTINGS, DEFAULT_TASKS, getDefaultFile, listDefaultCommits, listDefaultContributors, listDefaultFiles } from './defaults.js'
import { inTransaction } from './query.js'
import { createCommitsRepo } from './repos/commits.js'
import { createContributorsRepo } from './repos/contributors.js'
import { createFilesRepo } from './repos/files.js'
import { createSettingsRepo } from './repos/settings.js'
import { createTasksRepo } from './repos/tasks.js'

export { DEFAULT_SETTINGS }

const TIMESTAMPTZ_OID = 1184

// timestamptz keluar sebagai string ISO supaya bentuk respons API sama seperti saat memakai file JSON.
const isoTimestamps = {
  getTypeParser(oid, format) {
    if (oid === TIMESTAMPTZ_OID) return (raw) => new Date(raw).toISOString()
    return pg.types.getTypeParser(oid, format)
  },
}

export function createDataStore({ connectionString, poolMax } = {}) {
  const env = connectionString ? { connectionString, poolMax: poolMax ?? 10 } : readDatabaseEnv()
  const pool = new pg.Pool({ connectionString: env.connectionString, max: env.poolMax, types: isoTimestamps })

  const store = {
    tasks: createTasksRepo(pool),
    files: createFilesRepo(pool),
    contributors: createContributorsRepo(pool),
    commits: createCommitsRepo(pool),
    settings: createSettingsRepo(pool),
    getDefaultFile,

    async stats() {
      const [files, tasks, contributors, commits] = await Promise.all([
        store.files.count(),
        store.tasks.count(),
        store.contributors.count(),
        store.commits.count(),
      ])
      return { files, tasks, contributors, commits }
    },

    async ping() {
      await pool.query('SELECT 1')
    },

    // Mengisi data awal tanpa menimpa data yang sudah ada.
    seed() {
      return inTransaction(pool, async (client) => {
        for (const berkas of listDefaultFiles()) {
          await client.query(
            `INSERT INTO files (nama, bahasa, ringkasan, kode, bawaan) VALUES ($1, $2, $3, $4, true)
             ON CONFLICT (lower(nama)) DO NOTHING`,
            [berkas.nama, berkas.bahasa, berkas.ringkasan, berkas.kode],
          )
        }
        for (const task of DEFAULT_TASKS) {
          await client.query(
            `INSERT INTO tasks (id, teks, selesai, prioritas, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $5) ON CONFLICT (id) DO NOTHING`,
            [task.id, task.teks, task.selesai, task.prioritas, task.createdAt],
          )
        }
        for (const kontributor of listDefaultContributors()) {
          await client.query(
            `INSERT INTO contributors (id, nama_panggilan, nama_lengkap, peran, inisial)
             OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING`,
            [kontributor.id, kontributor.namaPanggilan, kontributor.namaLengkap, kontributor.peran, kontributor.inisial],
          )
        }
        await client.query(
          `SELECT setval(pg_get_serial_sequence('contributors', 'id'), (SELECT coalesce(max(id), 1) FROM contributors))`,
        )
        for (const commit of listDefaultCommits()) {
          await client.query(
            `INSERT INTO commits (hash, contributor_id, tanggal, pesan, deskripsi)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT (hash) DO NOTHING`,
            [commit.hash, commit.contributorId, commit.tanggal, commit.pesan, commit.deskripsi],
          )
        }
        await client.query('INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING')
      })
    },

    // Mengosongkan semua tabel lalu mengisi ulang. Hanya untuk dev dan tes.
    async resetAll() {
      await pool.query('TRUNCATE commits, contributors, tasks, files, settings RESTART IDENTITY')
      await store.seed()
    },

    close() {
      return pool.end()
    },
  }

  return store
}
