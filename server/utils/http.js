export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function sendData(res, data, status = 200, extra = {}) {
  return res.status(status).json({ data, ...extra })
}

export function sendError(res, status, code, message, details) {
  const error = { code, message }
  if (details && details.length > 0) {
    error.details = details
  }
  return res.status(status).json({ error })
}

export function parsePagination(query) {
  const limitParam = query.limit ?? query.perPage
  const perPage = clampInt(limitParam, 20, 1, 100)

  if (query.offset !== undefined) {
    const offset = clampInt(query.offset, 0, 0, 100000)
    const page = Math.floor(offset / perPage) + 1
    return { page, perPage, offset }
  }

  const page = clampInt(query.page, 1, 1, 10000)
  return { page, perPage, offset: (page - 1) * perPage }
}

export function applySort(items, sortParam, allowedFields) {
  if (!sortParam || typeof sortParam !== 'string') return items

  const rules = sortParam
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const desc = part.startsWith('-')
      const field = desc ? part.slice(1) : part
      return { field, desc }
    })
    .filter((rule) => allowedFields.includes(rule.field))

  if (rules.length === 0) return items

  return [...items].sort((a, b) => {
    for (const { field, desc } of rules) {
      const av = a[field]
      const bv = b[field]
      if (av === bv) continue
      if (av === undefined || av === null) return desc ? 1 : -1
      if (bv === undefined || bv === null) return desc ? -1 : 1
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv), 'id')
      if (cmp !== 0) return desc ? -cmp : cmp
    }
    return 0
  })
}

export function pickFields(item, fieldsParam) {
  if (!fieldsParam || typeof fieldsParam !== 'string') return item
  const requested = fieldsParam
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
  if (requested.length === 0) return item

  const projected = {}
  for (const key of requested) {
    if (Object.prototype.hasOwnProperty.call(item, key)) {
      projected[key] = item[key]
    }
  }
  return projected
}

export function sendCollection(res, req, items, { page, perPage, offset }) {
  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  const slice = items.slice(offset, offset + perPage)
  const projected = slice.map((item) => pickFields(item, req.query.fields))

  const buildLink = (targetPage) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(req.query)) {
      if (k === 'page' || k === 'offset' || v === undefined) continue
      params.set(k, String(v))
    }
    params.set('page', String(targetPage))
    params.set('perPage', String(perPage))
    return `${req.baseUrl}${req.path}?${params.toString()}`
  }

  res.setHeader('X-Total-Count', String(total))
  return res.status(200).json({
    data: projected,
    meta: { page, perPage, total, totalPages },
    links: {
      self: buildLink(page),
      next: page < totalPages ? buildLink(page + 1) : null,
      prev: page > 1 ? buildLink(page - 1) : null,
    },
  })
}

export function setAllowHeader(methods) {
  const value = methods.join(', ')
  return (_req, res) => {
    res.setHeader('Allow', value)
    res.status(204).end()
  }
}

export function methodNotAllowed(methods) {
  const value = methods.join(', ')
  return (req, res) => {
    res.setHeader('Allow', value)
    return sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      `Metode ${req.method} tidak didukung untuk ${req.originalUrl}. Gunakan: ${value}`,
    )
  }
}

function clampInt(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}
