import type { BlobStore } from "@vercel/board/backend-postgres";

/**
 * Attachments in a private Supabase Storage bucket, reached with the project's secret key. It signs
 * no uploads, so a file goes through the function and is at most 4 MB: Supabase's signed upload URLs
 * can't be held to one file's size or to a shorter life, which a board asks of a store that signs.
 */
export function supabaseStorage(options: { url: string; key: string; bucket: string }): BlobStore {
  const at = (key: string) => `${options.url}/storage/v1/object/${options.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  // A secret key (`sb_secret_…`) goes in `apikey` alone. The older service_role key is a JWT, and goes in both.
  const headers: Record<string, string> = { apikey: options.key, ...(options.key.startsWith("ey") ? { authorization: `Bearer ${options.key}` } : {}) };

  return {
    async put(key, data, contentType) {
      const response = await fetch(at(key), {
        method: "POST",
        headers: { ...headers, "content-type": contentType, "cache-control": "no-cache", "x-upsert": "false" },
        body: new Uint8Array(data),
      });
      if (!response.ok) throw new Error(`storage refused ${key}: ${response.status} ${await response.text()}`);
      await response.body?.cancel();
    },
    async get(key) {
      const response = await fetch(at(key), { headers });
      if (response.ok && response.body) return { data: response.body, contentType: response.headers.get("content-type") ?? "application/octet-stream" };
      const said = await response.text();
      // Storage says a missing object as a 400 whose body says 404.
      if (response.status === 404 || (response.status === 400 && /not_?found|"404"/i.test(said))) return null;
      throw new Error(`storage couldn't read ${key}: ${response.status} ${said}`);
    },
  };
}
