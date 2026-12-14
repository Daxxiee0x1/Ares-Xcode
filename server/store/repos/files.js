import { createFilter, likePattern, orderBy, updateAssignments } from '../query.js'

const COLUMNS = `nama, bahasa, ringkasan, kode, bawaan, updated_at AS "updatedAt"`
const SORTABLE = { nama: 'nama', bahasa: 'bahasa', updatedAt: 'updated_at' }
const EDITABLE = { bahasa: 'bahasa', ringkasan: 'ringkasan', kode: 'kode' }

export function createFilesRepo(pool) {
  return {
    async list({ bahasa, q, sort }, { limit, offset }) {
      const filter = createFilter()
      if (bahasa) filter.add('bahasa = ANY(?)', bahasa.split(',').map((b) => b.trim().toLowerCase()))
      if (q) {
        filter.add(
          `(nama ILIKE ? ESCAPE '\\' OR ringkasan ILIKE ? ESCAPE '\\' OR kode ILIKE ? ESCAPE '\\')`,
          likePattern(q),
        )
      }
      const order = orderBy(sort, SORTABLE, 'nama').sql
      const [rows, total] = await Promise.all([
        pool.query(
          `SELECT ${COLUMNS} FROM files ${filter.where()} ${order}, id LIMIT $${filter.params.length + 1} OFFSET $${filter.params.length + 2}`,
          [...filter.params, limit, offset],
        ),
        pool.query(`SELECT count(*)::int AS total FROM files ${filter.where()}`, filter.params),
      ])
      return { rows: rows.rows, total: total.rows[0].total }
    },

    async count() {
      const { rows } = await pool.query('SELECT count(*)::int AS total FROM files')
      return rows[0].total
    },

    async find(nama) {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM files WHERE nama = $1`, [nama])
      return rows[0] ?? null
    },

    // Mengembalikan null bila nama sudah dipakai (tanpa membedakan huruf besar/kecil).
    async create({ nama, bahasa, ringkasan, kode }) {
      const { rows } = await pool.query(
        `INSERT INTO files (nama, bahasa, ringkasan, kode) VALUES ($1, $2, $3, $4)
         ON CONFLICT (lower(nama)) DO NOTHING RETURNING ${COLUMNS}`,
        [nama, bahasa, ringkasan, kode],
      )
      return rows[0] ?? null
    },

    async update(nama, changes) {
      const { sql, values } = updateAssignments(changes, EDITABLE, 2)
      const { rows } = await pool.query(
        `UPDATE files SET ${sql}, updated_at = now() WHERE nama = $1 RETURNING ${COLUMNS}`,
        [nama, ...values],
      )
      return rows[0] ?? null
    },

    async remove(nama) {
      const { rowCount } = await pool.query('DELETE FROM files WHERE nama = $1', [nama])
      return rowCount > 0
    },

    async restoreDefault({ nama, bahasa, ringkasan, kode }) {
      const { rows } = await pool.query(
        `INSERT INTO files (nama, bahasa, ringkasan, kode, bawaan) VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (lower(nama)) DO UPDATE
           SET bahasa = EXCLUDED.bahasa, ringkasan = EXCLUDED.ringkasan, kode = EXCLUDED.kode,
               bawaan = true, updated_at = now()
         RETURNING ${COLUMNS}`,
        [nama, bahasa, ringkasan, kode],
      )
      return rows[0]
    },
  }
}
