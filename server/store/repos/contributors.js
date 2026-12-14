import { createFilter, likePattern, orderBy, updateAssignments } from '../query.js'

const COLUMNS = `id, nama_panggilan AS "namaPanggilan", nama_lengkap AS "namaLengkap", peran, inisial`
const SORTABLE = { id: 'id', namaLengkap: 'nama_lengkap', namaPanggilan: 'nama_panggilan', peran: 'peran' }
const EDITABLE = {
  namaPanggilan: 'nama_panggilan',
  namaLengkap: 'nama_lengkap',
  peran: 'peran',
  inisial: 'inisial',
}

export function createContributorsRepo(pool) {
  return {
    async list({ peran, q, sort }, { limit, offset }) {
      const filter = createFilter()
      if (peran) filter.add('lower(peran) = ANY(?)', peran.split(',').map((p) => p.trim().toLowerCase()))
      if (q) {
        filter.add(
          `(nama_lengkap ILIKE ? ESCAPE '\\' OR nama_panggilan ILIKE ? ESCAPE '\\' OR peran ILIKE ? ESCAPE '\\')`,
          likePattern(q),
        )
      }
      const order = orderBy(sort, SORTABLE, 'id').sql
      const [rows, total] = await Promise.all([
        pool.query(
          `SELECT ${COLUMNS} FROM contributors ${filter.where()} ${order}, id LIMIT $${filter.params.length + 1} OFFSET $${filter.params.length + 2}`,
          [...filter.params, limit, offset],
        ),
        pool.query(`SELECT count(*)::int AS total FROM contributors ${filter.where()}`, filter.params),
      ])
      return { rows: rows.rows, total: total.rows[0].total }
    },

    async count() {
      const { rows } = await pool.query('SELECT count(*)::int AS total FROM contributors')
      return rows[0].total
    },

    async find(id) {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM contributors WHERE id = $1`, [id])
      return rows[0] ?? null
    },

    async findWithCommitCount(id) {
      const { rows } = await pool.query(
        `SELECT ${COLUMNS}, (SELECT count(*)::int FROM commits WHERE contributor_id = contributors.id) AS "commitCount"
         FROM contributors WHERE id = $1`,
        [id],
      )
      return rows[0] ?? null
    },

    async create({ namaPanggilan, namaLengkap, peran, inisial }) {
      const { rows } = await pool.query(
        `INSERT INTO contributors (nama_panggilan, nama_lengkap, peran, inisial)
         VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
        [namaPanggilan, namaLengkap, peran, inisial],
      )
      return rows[0]
    },

    async update(id, changes) {
      const { sql, values } = updateAssignments(changes, EDITABLE, 2)
      const { rows } = await pool.query(
        `UPDATE contributors SET ${sql} WHERE id = $1 RETURNING ${COLUMNS}`,
        [id, ...values],
      )
      return rows[0] ?? null
    },

    // Commit milik kontributor ikut terhapus lewat ON DELETE CASCADE.
    async remove(id) {
      const { rowCount } = await pool.query('DELETE FROM contributors WHERE id = $1', [id])
      return rowCount > 0
    },
  }
}
