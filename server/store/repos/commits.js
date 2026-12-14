import crypto from 'node:crypto'
import { AppError } from '../../utils/http.js'
import { createFilter, likePattern, orderBy, updateAssignments } from '../query.js'

const FK_VIOLATION = '23503'
const UNIQUE_VIOLATION = '23505'

const COLUMNS = `hash, contributor_id AS "contributorId", tanggal, pesan, deskripsi`
const SORTABLE = { tanggal: 'tanggal', hash: 'hash', contributorId: 'contributor_id', pesan: 'pesan' }
const EDITABLE = { contributorId: 'contributor_id', pesan: 'pesan', deskripsi: 'deskripsi', tanggal: 'tanggal' }

function translateConstraintError(error, { hash, contributorId }) {
  if (error.code === FK_VIOLATION) {
    return new AppError(404, 'CONTRIBUTOR_NOT_FOUND', `Kontributor #${contributorId} tidak ditemukan.`)
  }
  if (error.code === UNIQUE_VIOLATION) {
    return new AppError(409, 'CONFLICT', `Commit dengan hash "${hash}" sudah ada.`)
  }
  return error
}

export function createCommitsRepo(pool) {
  return {
    // limit null berarti tanpa batas (dipakai untuk riwayat satu kontributor).
    async list({ contributorId, q, sort }, { limit, offset }) {
      const filter = createFilter()
      if (contributorId !== undefined) filter.add('contributor_id = ?', contributorId)
      if (q) {
        filter.add(
          `(hash ILIKE ? ESCAPE '\\' OR pesan ILIKE ? ESCAPE '\\' OR deskripsi ILIKE ? ESCAPE '\\')`,
          likePattern(q),
        )
      }
      const order = orderBy(sort, SORTABLE, '-tanggal').sql
      const [rows, total] = await Promise.all([
        pool.query(
          `SELECT ${COLUMNS} FROM commits ${filter.where()} ${order}, hash LIMIT $${filter.params.length + 1} OFFSET $${filter.params.length + 2}`,
          [...filter.params, limit, offset],
        ),
        pool.query(`SELECT count(*)::int AS total FROM commits ${filter.where()}`, filter.params),
      ])
      return { rows: rows.rows, total: total.rows[0].total }
    },

    async count() {
      const { rows } = await pool.query('SELECT count(*)::int AS total FROM commits')
      return rows[0].total
    },

    async find(hash) {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM commits WHERE hash = $1`, [hash])
      return rows[0] ?? null
    },

    async create({ hash, contributorId, tanggal, pesan, deskripsi }) {
      const finalHash = (hash ?? crypto.randomBytes(4).toString('hex').slice(0, 7)).toLowerCase()
      try {
        const { rows } = await pool.query(
          `INSERT INTO commits (hash, contributor_id, tanggal, pesan, deskripsi)
           VALUES ($1, $2, COALESCE($3::timestamptz, now()), $4, $5) RETURNING ${COLUMNS}`,
          [finalHash, contributorId, tanggal ?? null, pesan, deskripsi],
        )
        return rows[0]
      } catch (error) {
        throw translateConstraintError(error, { hash: finalHash, contributorId })
      }
    },

    async update(hash, changes) {
      const { sql, values } = updateAssignments(changes, EDITABLE, 2)
      try {
        const { rows } = await pool.query(
          `UPDATE commits SET ${sql} WHERE hash = $1 RETURNING ${COLUMNS}`,
          [hash, ...values],
        )
        return rows[0] ?? null
      } catch (error) {
        throw translateConstraintError(error, { hash, contributorId: changes.contributorId })
      }
    },

    async remove(hash) {
      const { rowCount } = await pool.query('DELETE FROM commits WHERE hash = $1', [hash])
      return rowCount > 0
    },
  }
}
