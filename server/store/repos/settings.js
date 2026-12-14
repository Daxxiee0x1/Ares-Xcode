import { DEFAULT_SETTINGS } from '../defaults.js'
import { inTransaction } from '../query.js'

const COLUMNS = `ukuran_editor AS "ukuranEditor", langkah_ukuran AS "langkahUkuran",
                 riwayat_ukuran AS "riwayatUkuran", tema`

const UPSERT = `
  INSERT INTO settings (id, ukuran_editor, langkah_ukuran, riwayat_ukuran, tema)
  VALUES (1, $1, $2, $3::smallint[], $4)
  ON CONFLICT (id) DO UPDATE
    SET ukuran_editor = EXCLUDED.ukuran_editor, langkah_ukuran = EXCLUDED.langkah_ukuran,
        riwayat_ukuran = EXCLUDED.riwayat_ukuran, tema = EXCLUDED.tema
  RETURNING ${COLUMNS}`

function toParams(settings) {
  return [settings.ukuranEditor, settings.langkahUkuran, settings.riwayatUkuran, settings.tema]
}

export function createSettingsRepo(pool) {
  async function read(client) {
    await client.query('INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING')
    const { rows } = await client.query(`SELECT ${COLUMNS} FROM settings WHERE id = 1 FOR UPDATE`)
    return rows[0]
  }

  return {
    get() {
      return inTransaction(pool, read)
    },

    async replace(settings) {
      const { rows } = await pool.query(UPSERT, toParams(settings))
      return rows[0]
    },

    // Mengubah ukuranEditor tanpa menyebut riwayatUkuran menambah ukuran baru ke riwayat (maks. 50).
    patch(changes) {
      return inTransaction(pool, async (client) => {
        const current = await read(client)
        const next = { ...current, ...changes }
        const sizeChanged = changes.ukuranEditor !== undefined && changes.ukuranEditor !== current.ukuranEditor
        if (sizeChanged && changes.riwayatUkuran === undefined) {
          next.riwayatUkuran = [...current.riwayatUkuran.slice(-49), changes.ukuranEditor]
        }
        const { rows } = await client.query(UPSERT, toParams(next))
        return rows[0]
      })
    },

    async reset() {
      const { rows } = await pool.query(UPSERT, toParams(DEFAULT_SETTINGS))
      return rows[0]
    },
  }
}
