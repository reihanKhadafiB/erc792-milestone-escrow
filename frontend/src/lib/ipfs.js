const IPFS_API_URL = process.env.NEXT_PUBLIC_IPFS_API || "http://127.0.0.1:5001";
const IPFS_GATEWAY_URL = process.env.NEXT_PUBLIC_IPFS_GATEWAY || "http://127.0.0.1:8080";

/**
 * Mengunggah file ke node IPFS lokal (Kubo) dan mengembalikan CIDv1.
 * Pastikan `ipfs daemon` berjalan dan CORS sudah dikonfigurasi.
 */
export async function uploadToLocalIPFS(file) {
  const formData = new FormData();
  formData.append("file", file);

  let response;
  try {
    response = await fetch(`${IPFS_API_URL}/api/v0/add?cid-version=1`, {
      method: "POST",
      body: formData,
    });
  } catch {
    throw new Error(
      "Gagal terhubung ke IPFS lokal (127.0.0.1:5001). Pastikan `ipfs daemon` sudah dijalankan."
    );
  }

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Upload IPFS gagal (${response.status}): ${errText}`);
  }

  const data = await response.json();
  return data.Hash;
}

export function getIPFSGatewayUrl(cid) {
  if (!cid) return "";
  return `${IPFS_GATEWAY_URL}/ipfs/${cid}`;
}
