import crypto from 'node:crypto'
import { createFilter, likePattern, orderBy, updateAssignments } from '../query.js'

const SELECT = `SELECT id, teks, selesai, prioritas, created_at AS "createdAt", updated_at AS "updatedAt" FROM tasks`
const SORTABLE = {
  teks: 'teks',
  selesai: 'selesai',
  prioritas: 'prioritas',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}
const EDITABLE = { teks: 'teks', selesai: 'selesai', prioritas: 'prioritas' }

export function createTasksRepo(pool) {
  return {
    async list({ status, prioritas, q, sort }, { limit, offset }) {
      const filter = createFilter()
      if (status === 'aktif') filter.add('selesai = ?', false)
      if (status === 'selesai') filter.add('selesai = ?', true)
      if (prioritas) filter.add('prioritas = ANY(?)', prioritas.split(',').map((p) => p.trim().toLowerCase()))
      if (q) filter.add(`teks ILIKE ? ESCAPE '\\'`, likePattern(q))

      const order = orderBy(sort, SORTABLE, 'createdAt').sql
      const [rows, total] = await Promise.all([
        pool.query(
          `${SELECT} ${filter.where()} ${order}, id LIMIT $${filter.params.length + 1} OFFSET $${filter.params.length + 2}`,
          [...filter.params, limit, offset],
        ),
        pool.query(`SELECT count(*)::int AS total FROM tasks ${filter.where()}`, filter.params),
      ])
      return { rows: rows.rows, total: total.rows[0].total }
    },

    async count() {
      const { rows } = await pool.query('SELECT count(*)::int AS total FROM tasks')
      return rows[0].total
    },

    async find(id) {
      const { rows } = await pool.query(`${SELECT} WHERE id = $1`, [id])
      return rows[0] ?? null
    },

    async create({ teks, selesai, prioritas }) {
      const id = `tugas-${crypto.randomUUID().slice(0, 8)}`
      const { rows } = await pool.query(
        `INSERT INTO tasks (id, teks, selesai, prioritas) VALUES ($1, $2, $3, $4)
         RETURNING id, teks, selesai, prioritas, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [id, teks, selesai, prioritas],
      )
      return rows[0]
    },

    async update(id, changes) {
      const { sql, values } = updateAssignments(changes, EDITABLE, 2)
      const { rows } = await pool.query(
        `UPDATE tasks SET ${sql}, updated_at = now() WHERE id = $1
         RETURNING id, teks, selesai, prioritas, created_at AS "createdAt", updated_at AS "updatedAt"`,
        [id, ...values],
      )
      return rows[0] ?? null
    },

    async remove(id) {
      const { rowCount } = await pool.query('DELETE FROM tasks WHERE id = $1', [id])
      return rowCount > 0
    },

    async removeCompletedOrAll(scope) {
      const { rowCount } = await pool.query(
        scope === 'all' ? 'DELETE FROM tasks' : 'DELETE FROM tasks WHERE selesai',
      )
      const { rows } = await pool.query('SELECT count(*)::int AS remaining FROM tasks')
      return { deleted: rowCount, remaining: rows[0].remaining }
    },
  }
}
