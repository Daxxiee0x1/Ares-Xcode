export function buildOpenApiSpec(baseUrl = '/api/v1') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Ares Xcode REST API',
      version: '1.0.0',
      description:
        'Backend REST API Express.js untuk ruang kerja Ares Xcode (berkas kode, tugas proyek, kontributor, riwayat commit, dan pengaturan editor).',
    },
    servers: [{ url: baseUrl }],
    paths: {
      '/health': {
        get: { summary: 'Status kesehatan server dan statistik data' },
        head: { summary: 'Cek liveness ringan tanpa body' },
        options: { summary: 'Daftar metode HTTP yang didukung' },
      },
      '/files': {
        get: { summary: 'Daftar berkas workspace dengan filter, sortir, fields, dan paginasi' },
        head: { summary: 'Header jumlah total berkas' },
        post: { summary: 'Buat berkas baru (201 Created + Location)' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/files/{name}': {
        get: { summary: 'Ambil detail satu berkas beserta ETag' },
        head: { summary: 'Cek keberadaan dan ETag berkas' },
        put: { summary: 'Ganti seluruh isi berkas' },
        patch: { summary: 'Perbarui sebagian field berkas' },
        delete: { summary: 'Hapus berkas (204 No Content)' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/files/{name}/reset': {
        post: { summary: 'Kembalikan berkas bawaan ke isi semula' },
      },
      '/tasks': {
        get: { summary: 'Daftar tugas dengan filter status/prioritas/q, sortir, dan paginasi' },
        head: { summary: 'Header jumlah total tugas' },
        post: { summary: 'Tambah tugas baru (201 Created + Location)' },
        delete: { summary: 'Hapus massal tugas (?status=selesai atau ?status=all)' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/tasks/{id}': {
        get: { summary: 'Ambil detail satu tugas' },
        head: { summary: 'Cek keberadaan tugas' },
        put: { summary: 'Ganti seluruh data tugas' },
        patch: { summary: 'Perbarui sebagian field tugas (mis. centang selesai)' },
        delete: { summary: 'Hapus satu tugas (204 No Content)' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/contributors': {
        get: { summary: 'Daftar kontributor tim' },
        head: { summary: 'Header jumlah kontributor' },
        post: { summary: 'Tambah kontributor baru' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/contributors/{id}': {
        get: { summary: 'Detail kontributor beserta jumlah commit' },
        head: { summary: 'Cek keberadaan kontributor' },
        put: { summary: 'Ganti seluruh data kontributor' },
        patch: { summary: 'Perbarui sebagian data kontributor' },
        delete: { summary: 'Hapus kontributor beserta commit terkait' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/contributors/{id}/commits': {
        get: { summary: 'Ambil daftar commit milik kontributor tertentu' },
        head: { summary: 'Header jumlah commit milik kontributor' },
        post: { summary: 'Catat commit baru untuk kontributor' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/commits': {
        get: { summary: 'Daftar seluruh commit dengan filter contributorId/q dan paginasi' },
        head: { summary: 'Header jumlah seluruh commit' },
        post: { summary: 'Catat commit baru' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/commits/{hash}': {
        get: { summary: 'Ambil detail commit berdasarkan hash' },
        head: { summary: 'Cek keberadaan commit' },
        put: { summary: 'Ganti seluruh metadata commit' },
        patch: { summary: 'Perbarui sebagian pesan atau deskripsi commit' },
        delete: { summary: 'Hapus commit (204 No Content)' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
      '/settings': {
        get: { summary: 'Ambil pengaturan workspace (ukuranEditor, langkahUkuran, tema)' },
        head: { summary: 'Cek ketersediaan pengaturan' },
        put: { summary: 'Ganti seluruh objek pengaturan workspace' },
        patch: { summary: 'Perbarui sebagian pengaturan workspace' },
        delete: { summary: 'Reset pengaturan workspace ke nilai bawaan' },
        options: { summary: 'Daftar metode yang diizinkan' },
      },
    },
  }
}
