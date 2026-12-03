// Pembuat file "Unduh Massal Hasil Ujian" (Excel / ZIP) untuk admin.
// Data berasal dari /api/admin/nilai/ekspor. Seluruh pembuatan file terjadi di
// BROWSER admin; tidak ada yang diunggah ke mana pun.
import { formatDateTime } from '@/lib/utils'
import { tanggalFile } from '@/lib/ekspor-akun'

type ModulXLSX = typeof import('xlsx')

export interface KomboNilai {
  kelas: string
  mapel_nama: string
  jumlah: number
}

export interface BarisNilaiEkspor {
  nis: string
  nama_siswa: string
  kelas: string
  nama_mapel: string
  benar: number | null
  total: number | null
  nilai: number | null
  grade: string | null
  kkm: number | null
  timestamp: string | null
  essay_aktif: boolean
  nilai_essay: number | null
  nilai_total: number | null
  dirilis: boolean
  nilai_edit: number | null
  grade_edit: string | null
}

export interface HasilKombo {
  kombo: KomboNilai
  baris: BarisNilaiEkspor[]
}

// ── Perhitungan nilai ────────────────────────────────────────────────────────

/** Nilai yang berlaku: gabungan PG+Essay bila essay aktif & sudah dirilis, selain itu nilai PG. */
export function nilaiEfektif(b: BarisNilaiEkspor): number | null {
  return b.essay_aktif && b.dirilis && b.nilai_total != null ? b.nilai_total : b.nilai
}

function statusEssay(b: BarisNilaiEkspor): string {
  if (!b.essay_aktif) return '-'
  if (b.dirilis) return 'Dirilis'
  return b.nilai_essay != null ? 'Sudah dinilai (belum dirilis)' : 'Belum dinilai'
}

export function statusLulus(b: BarisNilaiEkspor): string {
  const n = nilaiEfektif(b)
  if (n == null || b.kkm == null) return '-'
  return n >= b.kkm ? 'Lulus' : 'Tidak Lulus'
}

export interface RingkasanNilai {
  jumlah: number
  rata: number | null
  tertinggi: number | null
  terendah: number | null
  lulus: number
  persenLulus: number | null
}

export function ringkasan(baris: BarisNilaiEkspor[]): RingkasanNilai {
  const angka = baris.map(nilaiEfektif).filter((n): n is number => n != null)
  const lulus = baris.filter(b => statusLulus(b) === 'Lulus').length
  return {
    jumlah: baris.length,
    rata: angka.length ? Math.round((angka.reduce((a, b) => a + b, 0) / angka.length) * 10) / 10 : null,
    tertinggi: angka.length ? Math.max(...angka) : null,
    terendah: angka.length ? Math.min(...angka) : null,
    lulus,
    persenLulus: baris.length ? Math.round((lulus / baris.length) * 100) : null,
  }
}

// ── Penamaan ─────────────────────────────────────────────────────────────────

/** Buang karakter terlarang untuk nama file/sheet (\ / : * ? " < > | [ ] dan karakter kontrol). */
export function bersihkanNama(teks: string, maks = 80): string {
  const bersih = teks
    .replace(/[\\/:*?"<>|[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
  return (bersih || 'Tanpa nama').slice(0, maks).trim()
}

export function namaUnik(dasar: string, terpakai: Set<string>, maks: number): string {
  let nama = dasar.slice(0, maks).trim()
  let i = 2
  while (terpakai.has(nama.toLowerCase())) {
    const akhiran = ` (${i++})`
    nama = `${dasar.slice(0, maks - akhiran.length).trim()}${akhiran}`
  }
  terpakai.add(nama.toLowerCase())
  return nama
}

// ── Isi lembar ───────────────────────────────────────────────────────────────

type Sel = string | number | null
const v = (x: number | string | null | undefined): Sel => (x === null || x === undefined ? '' : x)

const JUDUL_TABEL = [
  'No', 'NIS', 'Nama Siswa', 'Nilai PG', 'Grade', 'Benar', 'Total Soal', 'KKM',
  'Nilai Essay', 'Nilai Akhir (PG+Essay)', 'Status Essay', 'Status', 'Nilai Remedial (Guru)', 'Tanggal Ujian',
]
const LEBAR_TABEL = [5, 14, 30, 9, 7, 7, 10, 6, 11, 20, 26, 13, 20, 20]

function barisSiswa(b: BarisNilaiEkspor, no: number): Sel[] {
  return [
    no, b.nis, b.nama_siswa, v(b.nilai), v(b.grade), v(b.benar), v(b.total), v(b.kkm),
    b.essay_aktif ? v(b.nilai_essay) : '-',
    v(nilaiEfektif(b)),
    statusEssay(b), statusLulus(b),
    v(b.nilai_edit),
    formatDateTime(b.timestamp),
  ]
}

function lembarKombo(XLSX: ModulXLSX, h: HasilKombo) {
  const r = ringkasan(h.baris)
  const aoa: Sel[][] = [
    ['REKAP HASIL UJIAN'],
    ['Mata Pelajaran', h.kombo.mapel_nama],
    ['Kelas', h.kombo.kelas],
    ['Diunduh', formatDateTime(new Date().toISOString())],
    [],
  ]
  if (h.baris.length === 0) {
    aoa.push(['Belum ada nilai untuk kelas dan mata pelajaran ini.'])
  } else {
    aoa.push(JUDUL_TABEL, ...h.baris.map((b, i) => barisSiswa(b, i + 1)))
    aoa.push(
      [],
      ['', '', 'Jumlah siswa', r.jumlah],
      ['', '', 'Rata-rata', v(r.rata)],
      ['', '', 'Tertinggi', v(r.tertinggi)],
      ['', '', 'Terendah', v(r.terendah)],
      ['', '', 'Lulus', `${r.lulus} dari ${r.jumlah} (${r.persenLulus ?? 0}%)`],
    )
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = LEBAR_TABEL.map(wch => ({ wch }))
  return ws
}

function lembarRingkasan(XLSX: ModulXLSX, hasil: HasilKombo[]) {
  const aoa: Sel[][] = [
    ['RINGKASAN HASIL UJIAN'],
    ['Diunduh', formatDateTime(new Date().toISOString())],
    [],
    ['No', 'Kelas', 'Mata Pelajaran', 'Jumlah Siswa', 'Rata-rata', 'Tertinggi', 'Terendah', 'Lulus', '% Lulus'],
    ...hasil.map((h, i) => {
      const r = ringkasan(h.baris)
      return [i + 1, h.kombo.kelas, h.kombo.mapel_nama, r.jumlah, v(r.rata), v(r.tertinggi), v(r.terendah), r.lulus, r.persenLulus == null ? '' : `${r.persenLulus}%`]
    }),
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [5, 12, 30, 13, 10, 10, 10, 8, 8].map(wch => ({ wch }))
  return ws
}

function lembarSemuaData(XLSX: ModulXLSX, hasil: HasilKombo[]) {
  const judul = ['No', 'Kelas', 'Mata Pelajaran', ...JUDUL_TABEL.slice(1)]
  let no = 0
  const isi = hasil.flatMap(h =>
    h.baris.map(b => {
      const s = barisSiswa(b, ++no)
      return [s[0], h.kombo.kelas, h.kombo.mapel_nama, ...s.slice(1)]
    })
  )
  const ws = XLSX.utils.aoa_to_sheet([judul, ...isi])
  ws['!cols'] = [5, 10, 26, ...LEBAR_TABEL.slice(1)].map(wch => ({ wch }))
  return ws
}

// ── Buku kerja ───────────────────────────────────────────────────────────────

function bukuGabungan(XLSX: ModulXLSX, hasil: HasilKombo[]) {
  const wb = XLSX.utils.book_new()
  const terpakai = new Set<string>()
  const tambah = (nama: string, ws: ReturnType<typeof lembarKombo>) =>
    XLSX.utils.book_append_sheet(wb, ws, namaUnik(nama, terpakai, 31))

  if (hasil.length > 1) {
    tambah('Ringkasan', lembarRingkasan(XLSX, hasil))
    tambah('Semua Data', lembarSemuaData(XLSX, hasil))
  }
  for (const h of hasil) {
    tambah(bersihkanNama(`${h.kombo.kelas} ${h.kombo.mapel_nama}`, 31), lembarKombo(XLSX, h))
  }
  return wb
}

function bukuSatuKombo(XLSX: ModulXLSX, h: HasilKombo) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, lembarKombo(XLSX, h), 'Nilai')
  return wb
}

// ── Unduh ────────────────────────────────────────────────────────────────────

export function picuUnduh(blob: Blob, namaFile: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = namaFile
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Satu file Excel; satu sheet per kelas–mapel (+ sheet Ringkasan & Semua Data bila lebih dari satu). */
export async function unduhExcelGabungan(hasil: HasilKombo[]): Promise<string> {
  const XLSX = await import('xlsx')
  const nama = `hasil-ujian-${tanggalFile()}.xlsx`
  XLSX.writeFile(bukuGabungan(XLSX, hasil), nama)
  return nama
}

/** ZIP berisi satu file Excel per kelas–mapel, dikelompokkan per folder kelas, plus Ringkasan.xlsx. */
export async function unduhZip(hasil: HasilKombo[]): Promise<string> {
  const [XLSX, { default: JSZip }] = await Promise.all([import('xlsx'), import('jszip')])
  const zip = new JSZip()
  const tulis = (wb: ReturnType<typeof bukuSatuKombo>) =>
    XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer

  const terpakai = new Set<string>()
  for (const h of hasil) {
    const folder = bersihkanNama(h.kombo.kelas, 40)
    const dasar = bersihkanNama(h.kombo.mapel_nama, 80)
    const nama = namaUnik(`${folder}/${dasar}`, terpakai, 200)
    zip.file(`${nama}.xlsx`, tulis(bukuSatuKombo(XLSX, h)))
  }
  const wbRingkasan = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wbRingkasan, lembarRingkasan(XLSX, hasil), 'Ringkasan')
  zip.file('Ringkasan.xlsx', tulis(wbRingkasan))

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  const nama = `hasil-ujian-${tanggalFile()}.zip`
  picuUnduh(blob, nama)
  return nama
}

// ── Siswa tidak lulus ────────────────────────────────────────────────────────

/**
 * Satu file Excel berisi siswa yang TIDAK LULUS (nilai berlaku < KKM), diurutkan per kelas lalu
 * per mapel. Sheet "Ringkasan" menghitung jumlah tidak lulus per kelas–mapel; sheet "Tidak Lulus"
 * berisi daftar siswanya. Mengembalikan null bila tidak ada satu pun siswa tidak lulus.
 */
export async function unduhTidakLulus(hasil: HasilKombo[]): Promise<{ nama: string; jumlah: number } | null> {
  const urut = [...hasil].sort((a, b) =>
    a.kombo.kelas.localeCompare(b.kombo.kelas, 'id', { numeric: true }) ||
    a.kombo.mapel_nama.localeCompare(b.kombo.mapel_nama, 'id', { numeric: true })
  )
  const gagal = urut.map(h => ({ h, baris: h.baris.filter(b => statusLulus(b) === 'Tidak Lulus') }))
  const jumlah = gagal.reduce((a, g) => a + g.baris.length, 0)
  if (jumlah === 0) return null

  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()

  const ringkas: Sel[][] = [
    ['SISWA TIDAK LULUS - RINGKASAN'],
    ['Diunduh', formatDateTime(new Date().toISOString())],
    [],
    ['No', 'Kelas', 'Mata Pelajaran', 'Jumlah Siswa', 'Tidak Lulus'],
    ...gagal.map((g, i) => [i + 1, g.h.kombo.kelas, g.h.kombo.mapel_nama, g.h.baris.length, g.baris.length]),
  ]
  const wsR = XLSX.utils.aoa_to_sheet(ringkas)
  wsR['!cols'] = [5, 12, 30, 13, 12].map(wch => ({ wch }))
  XLSX.utils.book_append_sheet(wb, wsR, 'Ringkasan')

  const daftar: Sel[][] = [['No', 'Kelas', 'Mata Pelajaran', 'NIS', 'Nama Siswa', 'Nilai Akhir', 'KKM', 'Catatan']]
  let no = 0
  for (const g of gagal) {
    for (const b of g.baris) {
      const catatan = b.essay_aktif && !b.dirilis ? 'Essay belum dirilis (nilai PG saja)' : ''
      daftar.push([++no, g.h.kombo.kelas, g.h.kombo.mapel_nama, b.nis, b.nama_siswa, v(nilaiEfektif(b)), v(b.kkm), catatan])
    }
  }
  const wsD = XLSX.utils.aoa_to_sheet(daftar)
  wsD['!cols'] = [5, 10, 28, 14, 30, 11, 6, 34].map(wch => ({ wch }))
  XLSX.utils.book_append_sheet(wb, wsD, 'Tidak Lulus')

  const nama = `siswa-tidak-lulus-${tanggalFile()}.xlsx`
  XLSX.writeFile(wb, nama)
  return { nama, jumlah }
}

// ── Ringkasan per mapel (mapel mudah vs sulit) ───────────────────────────────

/**
 * Kelompok mapel DIPERKIRAKAN dari kata kunci pada nama mapel (tabel mapel tidak
 * punya kolom kelompok). Yang tidak cocok masuk "Lainnya". Hanya untuk
 * memudahkan membaca ringkasan, bukan data resmi.
 */
export function kelompokMapel(nama: string): string {
  const n = nama.toLowerCase()
  const ada = (...kata: string[]) => kata.some(k => new RegExp(`(^|[^a-z])${k}([^a-z]|$)`).test(n))
  if (ada('agama', 'pai', 'pak', 'islam', 'kristen', 'katolik', 'hindu', 'buddha', 'budha', 'konghucu', 'akidah', 'aqidah', 'akhlak', 'fikih', 'fiqih', 'fiqh', 'tafsir', 'tauhid', 'quran', "qur'an", 'hadis', 'hadits', 'ski', 'budi pekerti')) return 'Agama dan Budi Pekerti'
  if (ada('bahasa', 'bhs', 'inggris', 'indonesia', 'arab', 'jawa', 'daerah', 'mandarin', 'jepang', 'sastra')) return 'Bahasa'
  if (ada('matematika', 'mtk', 'ipa', 'fisika', 'kimia', 'biologi', 'sains')) return 'Matematika dan IPA'
  if (ada('ips', 'sejarah', 'geografi', 'ekonomi', 'sosiologi', 'antropologi', 'pkn', 'ppkn', 'pancasila', 'kewarganegaraan')) return 'Sosial dan Kewarganegaraan'
  if (ada('seni', 'budaya', 'sbdp', 'prakarya', 'pkwu', 'pjok', 'olahraga', 'penjas', 'informatika', 'tik', 'komputer', 'keterampilan', 'kejuruan', 'produktif', 'kewirausahaan', 'wirausaha')) return 'Seni, Olahraga, dan Keterampilan'
  return 'Lainnya'
}

export const KATEGORI_PAHAM = [
  { min: 80, label: 'Dikuasai' },
  { min: 60, label: 'Cukup' },
  { min: 0, label: 'Perlu perhatian' },
] as const

export function kategoriPaham(persenLulus: number | null): string {
  if (persenLulus == null) return '-'
  return KATEGORI_PAHAM.find(k => persenLulus >= k.min)!.label
}

export interface StatMapel {
  mapel: string
  kelas: string        // kosong bila gabungan beberapa kelas
  kelompok: string
  jumlahMapel: number  // dipakai pada baris kelompok
  siswa: number
  lulus: number
  persenLulus: number | null
  rata: number | null
  selisihKkm: number | null  // rata-rata (nilai akhir - KKM); positif = di atas KKM
  terendah: number | null
  tertinggi: number | null
  belumEssay: number   // nilai yang essay-nya belum dirilis (hanya nilai PG yang terhitung)
  kategori: string
}

const bulat1 = (x: number) => Math.round(x * 10) / 10

/** Hitung statistik dari baris nilai. Hanya siswa yang punya nilai DAN KKM yang dihitung. */
function statDari(baris: BarisNilaiEkspor[], mapel: string, kelas: string, kelompok: string, jumlahMapel = 1): StatMapel | null {
  const sah = baris.filter(b => nilaiEfektif(b) != null && b.kkm != null)
  if (sah.length === 0) return null
  const nilai = sah.map(b => nilaiEfektif(b) as number)
  const selisih = sah.map(b => (nilaiEfektif(b) as number) - (b.kkm as number))
  const lulus = sah.filter(b => (nilaiEfektif(b) as number) >= (b.kkm as number)).length
  const persen = Math.round((lulus / sah.length) * 100)
  return {
    mapel, kelas, kelompok, jumlahMapel,
    siswa: sah.length, lulus, persenLulus: persen,
    rata: bulat1(nilai.reduce((a, b) => a + b, 0) / nilai.length),
    selisihKkm: bulat1(selisih.reduce((a, b) => a + b, 0) / selisih.length),
    terendah: Math.min(...nilai), tertinggi: Math.max(...nilai),
    belumEssay: sah.filter(b => b.essay_aktif && !b.dirilis).length,
    kategori: kategoriPaham(persen),
  }
}

export interface AnalisisMapel {
  perMapel: StatMapel[]       // urut dari paling mudah (selisih KKM terbesar) ke paling sulit
  perKelompok: StatMapel[]
  perKelasMapel: StatMapel[]
}

export function analisisMapel(hasil: HasilKombo[]): AnalisisMapel {
  const urutMudah = (a: StatMapel, b: StatMapel) =>
    (b.selisihKkm ?? -Infinity) - (a.selisihKkm ?? -Infinity) || a.mapel.localeCompare(b.mapel, 'id')

  const peta = new Map<string, BarisNilaiEkspor[]>()
  for (const h of hasil) peta.set(h.kombo.mapel_nama, [...(peta.get(h.kombo.mapel_nama) ?? []), ...h.baris])

  const perMapel: StatMapel[] = []
  const perKelompokBaris = new Map<string, { baris: BarisNilaiEkspor[]; mapel: Set<string> }>()
  for (const [nama, baris] of peta) {
    const kel = kelompokMapel(nama)
    const s = statDari(baris, nama, '', kel)
    if (!s) continue
    perMapel.push(s)
    const g = perKelompokBaris.get(kel) ?? { baris: [], mapel: new Set<string>() }
    g.baris.push(...baris); g.mapel.add(nama)
    perKelompokBaris.set(kel, g)
  }

  const perKelompok: StatMapel[] = []
  for (const [kel, g] of perKelompokBaris) {
    const s = statDari(g.baris, kel, '', kel, g.mapel.size)
    if (s) perKelompok.push(s)
  }

  const perKelasMapel: StatMapel[] = []
  for (const h of hasil) {
    const s = statDari(h.baris, h.kombo.mapel_nama, h.kombo.kelas, kelompokMapel(h.kombo.mapel_nama))
    if (s) perKelasMapel.push(s)
  }
  perKelasMapel.sort((a, b) =>
    a.kelas.localeCompare(b.kelas, 'id', { numeric: true }) || urutMudah(a, b))

  return { perMapel: perMapel.sort(urutMudah), perKelompok: perKelompok.sort(urutMudah), perKelasMapel }
}

export const CATATAN_ANALISIS_MAPEL = [
  'Cara membaca: mapel diurutkan dari yang paling dikuasai (rata-rata nilai paling jauh di ATAS KKM) sampai yang paling sulit (paling jauh di BAWAH KKM).',
  'Selisih KKM = rata-rata (nilai akhir siswa - KKM mapel itu). Memakai selisih, bukan hanya persen lulus, agar mapel ber-KKM tinggi tidak otomatis tampak lebih sulit.',
  `Kategori dari persen lulus: Dikuasai (${KATEGORI_PAHAM[0].min}% ke atas), Cukup (${KATEGORI_PAHAM[1].min}-${KATEGORI_PAHAM[0].min - 1}%), Perlu perhatian (di bawah ${KATEGORI_PAHAM[1].min}%).`,
  'Kelompok mapel diperkirakan otomatis dari kata kunci pada nama mapel, bukan data resmi sekolah.',
  'Nilai rendah bisa berarti soal terlalu sulit, bukan hanya siswa belum paham. Cek juga menu Analisis Ujian untuk melihat butir soalnya.',
  'Mapel dengan essay yang belum dirilis hanya terhitung dari nilai PG (lihat kolom "Essay belum dirilis"). Jumlah siswa yang kecil membuat angka mudah bergeser.',
  'Satu ujian hanyalah satu potret; kesimpulan lebih kuat bila pola yang sama muncul pada beberapa ujian.',
]

const JUDUL_STAT = ['No', 'Kelompok', 'Mata Pelajaran', 'Jumlah Siswa', 'Lulus', '% Lulus', 'Rata-rata', 'Selisih KKM', 'Terendah', 'Tertinggi', 'Kategori', 'Essay belum dirilis']
const LEBAR_STAT = [5, 30, 30, 13, 8, 9, 10, 12, 10, 10, 17, 17]

function barisStat(s: StatMapel, no: number): Sel[] {
  return [no, s.kelompok, s.mapel, s.siswa, s.lulus, s.persenLulus == null ? '' : `${s.persenLulus}%`,
    v(s.rata), v(s.selisihKkm), v(s.terendah), v(s.tertinggi), s.kategori, s.belumEssay || '']
}

/**
 * Satu file Excel ringkasan per mapel: sheet "Per Mapel" (urut mudah -> sulit),
 * "Per Kelompok", "Per Kelas-Mapel", dan "Catatan". Null bila tidak ada nilai yang bisa dihitung.
 */
export async function unduhAnalisisMapelExcel(hasil: HasilKombo[]): Promise<{ nama: string; jumlah: number } | null> {
  const a = analisisMapel(hasil)
  if (a.perMapel.length === 0) return null
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const tambah = (nama: string, aoa: Sel[][], lebar: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    ws['!cols'] = lebar.map(wch => ({ wch }))
    XLSX.utils.book_append_sheet(wb, ws, nama)
  }

  tambah('Per Mapel', [JUDUL_STAT, ...a.perMapel.map((s, i) => barisStat(s, i + 1))], LEBAR_STAT)

  tambah('Per Kelompok', [
    ['No', 'Kelompok', 'Jumlah Mapel', 'Jumlah Siswa', 'Lulus', '% Lulus', 'Rata-rata', 'Selisih KKM', 'Terendah', 'Tertinggi', 'Kategori'],
    ...a.perKelompok.map((s, i) => [i + 1, s.kelompok, s.jumlahMapel, s.siswa, s.lulus, s.persenLulus == null ? '' : `${s.persenLulus}%`,
      v(s.rata), v(s.selisihKkm), v(s.terendah), v(s.tertinggi), s.kategori] as Sel[]),
  ], [5, 34, 13, 13, 8, 9, 10, 12, 10, 10, 17])

  tambah('Per Kelas-Mapel', [
    ['No', 'Kelas', ...JUDUL_STAT.slice(1)],
    ...a.perKelasMapel.map((s, i) => { const r = barisStat(s, i + 1); return [r[0], s.kelas, ...r.slice(1)] as Sel[] }),
  ], [5, 10, ...LEBAR_STAT.slice(1)])

  tambah('Catatan', [['CATATAN'], ...CATATAN_ANALISIS_MAPEL.map(c => [c] as Sel[])], [140])

  const nama = `ringkasan-per-mapel-${tanggalFile()}.xlsx`
  XLSX.writeFile(wb, nama)
  return { nama, jumlah: a.perMapel.length }
}
