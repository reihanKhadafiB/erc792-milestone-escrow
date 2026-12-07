# Milestone Escrow

**Escrow jasa digital berbasis blockchain, dengan pembayaran yang dikunci per milestone.** Client dan freelancer menyepakati kriteria kerja, dana disimpan di smart contract, lalu dicairkan saat hasil disetujui atau setelah masa review berakhir. Jika ada sengketa, kontrak meneruskan proses ke antarmuka arbitrase ERC-792.

> Proyek tugas akhir / prototipe akademik. Gunakan Sepolia atau jaringan lokal untuk pengembangan. Jangan gunakan dana atau private key bernilai nyata.

## Fitur

- Proyek dengan satu atau lebih milestone, nominal, kriteria IPFS, deadline, dan masa review.
- Dana milestone dikunci di `MilestoneEscrow` sebelum pekerjaan dimulai.
- Freelancer mengirim preview; client menyetujui atau mengajukan sengketa.
- Freelancer dapat mengklaim dana setelah review timeout jika client tidak merespons.
- Sengketa mendukung bukti CID IPFS serta putusan client, freelancer, atau pembagian 50:50.
- Kontrak `MockArbitrator` untuk menguji alur ERC-792 secara deterministik.
- dApp Next.js untuk interaksi wallet, pengelolaan proyek, dan upload ke IPFS lokal.

## Alur kerja

```text
Client membuat proyek dan mengunci kriteria
        ↓
Client mendanai milestone
        ↓
Freelancer mengirim hasil / preview
        ↓
Client menyetujui ─────────────→ Dana cair ke freelancer
        atau mengajukan sengketa → Arbitrator memberi putusan
        atau tidak merespons ────→ Freelancer klaim setelah timeout
```

Status dikelola per milestone. Kontrak hanya mencatat CID; konten yang diunggah ke IPFS dapat diakses oleh pihak yang mengetahui CID. Jangan unggah dokumen sensitif.

## Struktur repositori

```text
blockchain/   Solidity, Hardhat, skrip deploy, dan pengujian kontrak
frontend/     Aplikasi Next.js
docs/         Laporan gas dan hasil analisis statis Slither
```

## Teknologi

- Solidity `0.8.24`, Hardhat, OpenZeppelin Contracts
- Next.js, React, ethers.js v6
- IPFS Kubo API lokal
- Ethereum Sepolia untuk deployment uji

## Persiapan

Prasyarat: Node.js versi LTS yang didukung Hardhat, npm, MetaMask, dan (opsional untuk unggah berkas) IPFS Kubo.

Pasang dependensi pada setiap aplikasi:

```bash
cd blockchain && npm install
cd ../frontend && npm install
```

### Jalankan kontrak secara lokal

Terminal pertama:

```bash
cd blockchain
npx hardhat node
```

Terminal kedua, deploy ke node lokal:

```bash
cd blockchain
npx hardhat run scripts/deploy.js --network localhost
```

Skrip menulis alamat kontrak ke `blockchain/deployed-addresses.json`. Untuk jaringan lokal Hardhat, akun dan alamat default frontend berasal dari node lokal.

### Jalankan frontend

```bash
cd frontend
cp .env.example .env.local
npm run dev
```

Buka `http://localhost:3000`, hubungkan MetaMask ke jaringan yang sesuai dengan `NEXT_PUBLIC_CHAIN_ID`, lalu muat ulang proyek setelah transaksi berhasil. Untuk upload berkas ke IPFS lokal, jalankan Kubo dan aktifkan akses API dari browser (`127.0.0.1:5001`) serta gateway (`127.0.0.1:8080`).

## Pengujian dan pemeriksaan

```bash
cd blockchain
npm test
npm run compile
```

Tes mencakup alur milestone, timeout, dispute, akses peran, putusan arbitrator, dan callback adversarial. Laporan pengukuran gas dan analisis Slither tersedia di `docs/gas-report.txt` dan `docs/slither-report.txt`. Slither masih mencatat pola reentrancy pada `fundDisputeDefense()` karena ID sengketa baru tersedia setelah panggilan arbitrator; fungsi memakai `nonReentrant` dan skenario callback lintas sengketa diuji. Temuan tersebut tetap perlu ditinjau manual.

## Deploy ke Sepolia

1. Siapkan wallet khusus testnet dan Sepolia ETH dari faucet. Sepolia ETH adalah token uji.
2. Buat file `blockchain/.env` berdasarkan `.env.example`:

   ```env
   SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
   PRIVATE_KEY=0xPRIVATE_KEY_WALLET_TESTNET
   ```

3. Deploy kontrak:

   ```bash
   cd blockchain
   npm run deploy:sepolia
   ```

4. Salin alamat hasil deploy ke `frontend/.env.local` dan set jaringan:

   ```env
   NEXT_PUBLIC_CHAIN_ID=11155111
   NEXT_PUBLIC_ESCROW_ADDRESS=0xALAMAT_MILESTONE_ESCROW
   NEXT_PUBLIC_ARBITRATOR_ADDRESS=0xALAMAT_MOCK_ARBITRATOR
   ```

5. Mulai ulang frontend setelah mengubah environment. Pastikan MetaMask dan dApp sama-sama menggunakan Sepolia.

Jangan pernah menyimpan `.env`, private key, atau seed phrase dalam Git maupun membagikannya. File `.env` lokal diabaikan oleh Git.

## Menggunakan dApp

1. Hubungkan wallet Client dan pastikan jaringan benar.
2. Masukkan alamat publik wallet Freelancer, kriteria pekerjaan, nominal, deadline, dan masa review.
3. Buat proyek; kemudian masukkan ID proyek untuk membukanya.
4. Danai milestone sebagai Client. Berpindah ke akun Freelancer untuk mengirim CID preview.
5. Client dapat menyetujui atau mengajukan sengketa. Dalam sengketa, masing-masing pihak dapat mengunci CID bukti; Freelancer dapat menyetor deposit pembelaan.
6. Pada lingkungan uji, akun pemilik `MockArbitrator` memilih putusan. Untuk klaim timeout, Freelancer memanggil fungsi klaim setelah batas review lewat.

Gunakan alamat wallet publik saja pada kolom aplikasi. Simpan private key hanya untuk proses deploy lokal dan jangan pernah menaruhnya di frontend.

## Konfigurasi

| Variabel | Lokasi | Keterangan |
|---|---|---|
| `SEPOLIA_RPC_URL` | `blockchain/.env` | RPC Ethereum Sepolia |
| `PRIVATE_KEY` | `blockchain/.env` | Key wallet testnet untuk deploy |
| `NEXT_PUBLIC_CHAIN_ID` | `frontend/.env.local` | `31337` lokal atau `11155111` Sepolia |
| `NEXT_PUBLIC_ESCROW_ADDRESS` | `frontend/.env.local` | Alamat kontrak escrow |
| `NEXT_PUBLIC_ARBITRATOR_ADDRESS` | `frontend/.env.local` | Alamat kontrak arbitrator |
| `NEXT_PUBLIC_IPFS_API` | `frontend/.env.local` | Endpoint API Kubo lokal |
| `NEXT_PUBLIC_IPFS_GATEWAY` | `frontend/.env.local` | Gateway IPFS untuk membaca CID |

## Catatan batasan

- `MockArbitrator` adalah penengah simulasi untuk pengujian, bukan layanan juri terdesentralisasi produksi.
- CID memberi verifikasi konten, bukan privasi. Enkripsi file dan manajemen kunci berada di luar cakupan prototipe.
- Pengguna harus mengirim transaksi klaim timeout; dana tidak berpindah otomatis tanpa pemanggilan fungsi on-chain.
- Laporan Slither memuat temuan yang membutuhkan tinjauan manual; analisis statis bukan audit keamanan formal.

## Lisensi

Kode kontrak menyatakan SPDX `MIT`. Tambahkan file lisensi di akar repositori bila ingin menetapkan lisensi yang sama untuk seluruh proyek.
