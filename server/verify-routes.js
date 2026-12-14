import assert from 'node:assert/strict'
import './env.js'
import { createApp } from './app.js'
import { createDataStore } from './store/dataStore.js'

function requireTestDatabase() {
  const testUrl = process.env.DATABASE_URL_TEST
  if (!testUrl) {
    throw new Error('DATABASE_URL_TEST belum diisi di .env. Tes ini mengosongkan tabel, jadi butuh database tes sendiri.')
  }
  if (testUrl === process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL_TEST sama dengan DATABASE_URL. Pakai database terpisah agar data utama tidak terhapus.')
  }
  return testUrl
}

async function run() {
  const store = createDataStore({ connectionString: requireTestDatabase() })
  await store.resetAll()
  const { app } = createApp({ store })

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
  })

  const { port } = server.address()
  const base = `http://127.0.0.1:${port}/api/v1`

  async function req(method, pathname, body) {
    const res = await fetch(`${base}${pathname}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    return { status: res.status, headers: res.headers, json, text }
  }

  const results = []
  async function check(label, fn) {
    await fn()
    results.push(`PASS: ${label}`)
  }

  try {
    await check('GET /api/v1 discovery + rate-limit headers', async () => {
      const r = await req('GET', '')
      assert.equal(r.status, 200)
      assert.ok(r.json.data.endpoints.files)
      assert.ok(r.headers.get('x-ratelimit-limit'))
      assert.ok(r.headers.get('x-request-id'))
    })

    await check('HEAD & GET /health + GET /openapi.json', async () => {
      const head = await req('HEAD', '/health')
      assert.equal(head.status, 200)
      assert.equal(head.text, '')

      const get = await req('GET', '/health')
      assert.equal(get.status, 200)
      assert.equal(get.json.data.status, 'ok')

      const spec = await req('GET', '/openapi.json')
      assert.equal(spec.status, 200)
      assert.equal(spec.json.openapi, '3.0.3')
    })

    await check('OPTIONS /files returns Allow header', async () => {
      const r = await req('OPTIONS', '/files')
      assert.equal(r.status, 204)
      assert.match(r.headers.get('allow') || '', /POST/)
    })

    await check('Files CRUD: GET, POST, HEAD, PUT, PATCH, reset, DELETE', async () => {
      const list = await req('GET', '/files?sort=nama&fields=nama,bahasa')
      assert.equal(list.status, 200)
      assert.equal(list.json.meta.total, 3)
      assert.ok(list.json.data[0].nama)
      assert.equal(list.json.data[0].kode, undefined)

      const created = await req('POST', '/files', {
        nama: 'app.js',
        bahasa: 'js',
        ringkasan: 'Skrip contoh',
        kode: 'console.log("ok")',
      })
      assert.equal(created.status, 201)
      assert.ok(created.headers.get('location')?.endsWith('/app.js'))

      const dup = await req('POST', '/files', { nama: 'app.js', bahasa: 'js' })
      assert.equal(dup.status, 409)

      const head = await req('HEAD', '/files/app.js')
      assert.equal(head.status, 200)
      assert.ok(head.headers.get('etag'))

      const put = await req('PUT', '/files/app.js', {
        bahasa: 'js',
        ringkasan: 'Diperbarui penuh',
        kode: 'export const x = 1',
      })
      assert.equal(put.status, 200)
      assert.equal(put.json.data.ringkasan, 'Diperbarui penuh')

      const patch = await req('PATCH', '/files/app.js', { kode: 'export const x = 2' })
      assert.equal(patch.status, 200)
      assert.equal(patch.json.data.kode, 'export const x = 2')
      assert.equal(patch.json.data.ringkasan, 'Diperbarui penuh')

      const del = await req('DELETE', '/files/app.js')
      assert.equal(del.status, 204)

      const missing = await req('GET', '/files/app.js')
      assert.equal(missing.status, 404)

      await req('PATCH', '/files/index.html', { kode: '<h1>Ubah</h1>' })
      const reset = await req('POST', '/files/index.html/reset')
      assert.equal(reset.status, 200)
      assert.match(reset.json.data.kode, /Halo, dunia!/)
    })

    await check('Tasks CRUD + bulk DELETE + validation 422', async () => {
      const bad = await req('POST', '/tasks', { teks: '' })
      assert.equal(bad.status, 422)
      assert.equal(bad.json.error.code, 'VALIDATION_ERROR')

      const created = await req('POST', '/tasks', { teks: 'Uji API Express', prioritas: 'tinggi' })
      assert.equal(created.status, 201)
      const id = created.json.data.id

      const patched = await req('PATCH', `/tasks/${id}`, { selesai: true })
      assert.equal(patched.status, 200)
      assert.equal(patched.json.data.selesai, true)

      const replaced = await req('PUT', `/tasks/${id}`, {
        teks: 'Uji API Express (final)',
        selesai: false,
        prioritas: 'rendah',
      })
      assert.equal(replaced.status, 200)
      assert.equal(replaced.json.data.prioritas, 'rendah')

      const filtered = await req('GET', '/tasks?status=aktif&page=1&perPage=10')
      assert.equal(filtered.status, 200)
      assert.ok(filtered.json.data.some((t) => t.id === id))

      const deleted = await req('DELETE', `/tasks/${id}`)
      assert.equal(deleted.status, 204)

      const bulk = await req('DELETE', '/tasks?status=selesai')
      assert.equal(bulk.status, 200)
      assert.ok(bulk.json.data.deleted >= 1)
    })

    await check('Contributors & Commits nested + direct CRUD', async () => {
      const list = await req('GET', '/contributors')
      assert.equal(list.status, 200)
      assert.equal(list.json.meta.total, 5)

      const created = await req('POST', '/contributors', {
        namaPanggilan: 'Nadia',
        namaLengkap: 'Nadia Putri',
        peran: 'Backend',
      })
      assert.equal(created.status, 201)
      const cid = created.json.data.id

      const patched = await req('PATCH', `/contributors/${cid}`, { peran: 'Backend Lead' })
      assert.equal(patched.status, 200)
      assert.equal(patched.json.data.peran, 'Backend Lead')

      const commit = await req('POST', `/contributors/${cid}/commits`, {
        pesan: 'Tambah endpoint REST Express',
        deskripsi: 'Mendukung GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS.',
      })
      assert.equal(commit.status, 201)
      const hash = commit.json.data.hash

      const nested = await req('GET', `/contributors/${cid}/commits`)
      assert.equal(nested.status, 200)
      assert.equal(nested.json.data.commit.length, 1)

      const commitPatch = await req('PATCH', `/commits/${hash}`, {
        pesan: 'Tambah endpoint REST Express v1',
      })
      assert.equal(commitPatch.status, 200)

      const commitPut = await req('PUT', `/commits/${hash}`, {
        contributorId: cid,
        pesan: 'Endpoint REST lengkap',
        deskripsi: 'Terverifikasi otomatis',
        tanggal: new Date().toISOString(),
      })
      assert.equal(commitPut.status, 200)

      assert.equal((await req('DELETE', `/commits/${hash}`)).status, 204)
      assert.equal((await req('DELETE', `/contributors/${cid}`)).status, 204)
    })

    await check('Settings GET, PATCH, PUT, DELETE (reset)', async () => {
      const g = await req('GET', '/settings')
      assert.equal(g.status, 200)
      assert.equal(g.json.data.ukuranEditor, 14)

      const p = await req('PATCH', '/settings', { ukuranEditor: 18, tema: 'dark' })
      assert.equal(p.status, 200)
      assert.equal(p.json.data.ukuranEditor, 18)
      assert.equal(p.json.data.tema, 'dark')

      const put = await req('PUT', '/settings', {
        ukuranEditor: 16,
        langkahUkuran: 2,
        riwayatUkuran: [14, 16],
        tema: 'light',
      })
      assert.equal(put.status, 200)
      assert.equal(put.json.data.langkahUkuran, 2)

      const reset = await req('DELETE', '/settings')
      assert.equal(reset.status, 200)
      assert.equal(reset.json.data.ukuranEditor, 14)
    })

    await check('Perilaku database: cascade, constraint, riwayat ukuran, input berbahaya', async () => {
      const contributor = await req('POST', '/contributors', {
        namaPanggilan: 'Uji',
        namaLengkap: 'Penguji Cascade',
        peran: 'QA',
      })
      const cid = contributor.json.data.id
      assert.equal(contributor.json.data.inisial, 'PC')

      const first = await req('POST', `/contributors/${cid}/commits`, { pesan: 'satu', hash: 'abcdef1' })
      assert.equal(first.status, 201)
      assert.match(first.json.data.tanggal, /^\d{4}-\d{2}-\d{2}T.*Z$/)

      const duplicate = await req('POST', '/commits', { contributorId: cid, pesan: 'dua', hash: 'ABCDEF1' })
      assert.equal(duplicate.status, 409)

      const orphan = await req('POST', '/commits', { contributorId: 999999, pesan: 'yatim' })
      assert.equal(orphan.status, 404)
      assert.equal(orphan.json.error.code, 'CONTRIBUTOR_NOT_FOUND')

      const movedToMissing = await req('PATCH', '/commits/abcdef1', { contributorId: 999999 })
      assert.equal(movedToMissing.status, 404)

      assert.equal((await req('DELETE', `/contributors/${cid}`)).status, 204)
      assert.equal((await req('GET', '/commits/abcdef1')).status, 404)

      const injection = await req('GET', `/tasks?q=${encodeURIComponent("'; DROP TABLE tasks;--")}`)
      assert.equal(injection.status, 200)
      assert.equal(injection.json.meta.total, 0)

      const wildcard = await req('GET', `/tasks?q=${encodeURIComponent('%')}`)
      assert.equal(wildcard.json.meta.total, 0)

      const badSort = await req('GET', `/tasks?sort=${encodeURIComponent('teks; DROP TABLE tasks')}`)
      assert.equal(badSort.status, 200)
      assert.ok((await req('GET', '/tasks')).json.meta.total >= 1)

      const paged = await req('GET', '/commits?perPage=5&page=2')
      assert.equal(paged.json.data.length, 5)
      assert.ok(paged.json.meta.total > 5)

      await req('DELETE', '/settings')
      await req('PATCH', '/settings', { ukuranEditor: 16 })
      const settings = await req('PATCH', '/settings', { ukuranEditor: 18 })
      assert.deepEqual(settings.json.data.riwayatUkuran, [14, 16, 18])
    })

    await check('Error handling: 405 Method Not Allowed & 404 Not Found', async () => {
      const mna = await req('DELETE', '/health')
      assert.equal(mna.status, 405)
      assert.ok(mna.headers.get('allow'))

      const nf = await req('GET', '/tidak-ada')
      assert.equal(nf.status, 404)
      assert.equal(nf.json.error.code, 'ROUTE_NOT_FOUND')
    })

    for (const line of results) console.log(line)
    console.log(`Semua ${results.length} skenario verifikasi rute lulus.`)
  } finally {
    server.close()
    await store.close()
  }
}

run().catch((err) => {
  console.error('Verifikasi gagal:', err)
  process.exit(1)
})
