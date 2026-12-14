export function likePattern(text) {
  return `%${text.trim().replace(/[\\%_]/g, '\\$&')}%`
}

export function createFilter() {
  const clauses = []
  const params = []
  return {
    add(sqlWithPlaceholder, value) {
      params.push(value)
      clauses.push(sqlWithPlaceholder.replaceAll('?', `$${params.length}`))
    },
    where() {
      return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    },
    params,
  }
}

// sortParam memakai format API: "-tanggal,hash". Hanya field di `columns` yang diterima,
// jadi nama kolom tidak pernah berasal dari input pengguna.
export function orderBy(sortParam, columns, fallback) {
  const requested = typeof sortParam === 'string' ? sortParam : fallback
  const rules = requested
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({ field: part.replace(/^-/, ''), desc: part.startsWith('-') }))
    .filter((rule) => Object.hasOwn(columns, rule.field))

  const usable = rules.length > 0 ? rules : orderBy(fallback, columns, fallback).rules
  const sql = usable.map((rule) => `${columns[rule.field]} ${rule.desc ? 'DESC' : 'ASC'}`).join(', ')
  return { sql: `ORDER BY ${sql}`, rules: usable }
}

export function updateAssignments(changes, columns, firstPlaceholder) {
  const entries = Object.entries(changes).filter(([field]) => Object.hasOwn(columns, field))
  return {
    sql: entries.map(([field], i) => `${columns[field]} = $${firstPlaceholder + i}`).join(', '),
    values: entries.map(([, value]) => value),
  }
}

export async function inTransaction(pool, work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const outcome = await work(client)
    await client.query('COMMIT')
    return outcome
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
