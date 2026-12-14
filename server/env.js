import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL belum diisi. Salin .env.example menjadi .env lalu isi nilainya.')
    .refine((value) => /^postgres(ql)?:\/\//.test(value), 'DATABASE_URL harus diawali postgresql://'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
})

export function readDatabaseEnv() {
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    const reasons = parsed.error.issues.map((issue) => `- ${issue.message}`).join('\n')
    throw new Error(`Konfigurasi database tidak valid:\n${reasons}`)
  }
  return { connectionString: parsed.data.DATABASE_URL, poolMax: parsed.data.DB_POOL_MAX }
}
