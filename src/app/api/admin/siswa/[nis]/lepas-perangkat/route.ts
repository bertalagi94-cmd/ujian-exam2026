// POST /api/admin/siswa/[nis]/lepas-perangkat
//
// "Keluarkan siswa dari semua perangkat": melepas pengikatan perangkat (device_id)
// pada sesi ujian siswa yang BELUM selesai. Dipakai admin saat siswa tidak bisa
// lanjut ujian karena akunnya masih tercatat aktif di perangkat lain (HP rusak,
// browser lama masih terbuka, ganti perangkat di tengah ujian, dsb.).
//
// Cara kerja (mengikuti aturan yang sudah ada, tanpa mengubah alur ujian):
//  - siswa_ujian.device_id dikosongkan  -> perangkat mana pun boleh login berikutnya
//    (validasi/route.ts hanya menolak bila device_id terisi & beda).
//  - siswa_ujian.last_heartbeat dikosongkan -> perangkat lama tidak lagi dianggap "masih aktif".
//  - Begitu siswa login di perangkat BARU, device_id tersimpan = perangkat baru, sehingga
//    perangkat lama otomatis ditolak pada cek berikutnya (cek-sesi / sync / selesai) dan
//    layarnya berhenti ("diambil alih perangkat lain").
//
// Yang TIDAK diubah: nilai, jawaban, status sesi, sisa waktu, dan jatah reset siswa.
// Sesi berstatus SELESAI tidak disentuh.
import { NextRequest, NextResponse } from 'next/server'
import { tenantDb, yayasanIdDari } from '@/lib/tenant'
import { requireRoleAktif } from '@/lib/status-akun'
import { catatAktivitas } from '@/lib/aktivitas'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, props: { params: Promise<{ nis: string }> }) {
  const { nis } = await props.params
  const auth = await requireRoleAktif(req, ['ADMIN'])
  if ('error' in auth) return auth.error

  const db: any = tenantDb(yayasanIdDari(auth.user))

  // Pastikan siswa ini milik yayasan admin (tenantDb memfilter otomatis).
  const { data: siswa, error: errSiswa } = await db.from('siswa').select('nis, nama').eq('nis', nis).maybeSingle()
  if (errSiswa) return NextResponse.json({ error: errSiswa.message }, { status: 500 })
  if (!siswa) return NextResponse.json({ error: 'Siswa tidak ditemukan' }, { status: 404 })

  const { data, error } = await db
    .from('siswa_ujian')
    .update({ device_id: null, last_heartbeat: null })
    .eq('nis', nis)
    .neq('status', 'SELESAI')
    .select('sesi_id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const jumlah = (data ?? []).length
  catatAktivitas(
    db, auth.user.username, 'LEPAS_PERANGKAT_SISWA',
    `Admin melepas perangkat siswa ${siswa.nama} (${nis}) pada ${jumlah} sesi ujian`
  )

  return NextResponse.json({
    ok: true,
    jumlah,
    message: jumlah > 0
      ? `Perangkat ${siswa.nama} dilepas dari ${jumlah} sesi ujian. Minta siswa login ulang di perangkat yang akan dipakai.`
      : `${siswa.nama} tidak punya sesi ujian aktif yang terikat ke perangkat. Jika masih tidak bisa masuk, minta siswa menutup aplikasi/browser lalu login ulang.`,
  })
}
