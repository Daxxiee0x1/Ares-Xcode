import { sendError } from '../utils/http.js'

export function validateBody(schema) {
  return function validateBodyMiddleware(req, res, next) {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        code: String(issue.code || 'INVALID_VALUE').toUpperCase(),
        message: issue.message,
      }))
      return sendError(res, 422, 'VALIDATION_ERROR', 'Validasi payload gagal.', details)
    }
    req.validatedBody = result.data
    return next()
  }
}
