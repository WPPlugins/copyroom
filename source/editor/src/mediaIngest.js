"use client";

/**
 * Pure helpers for media ingestion: classifying sources, turning data URLs
 * to files, and verifying file constraints before upload.
 */

const ACCEPTED_MIMES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
];
const MAX_UPLOAD_SIZE = 10 * 1024 * 1024; // 10 MB

export function classifyImageSrc(src) {
  if (!src || typeof src !== "string") return "invalid";
  const s = src.trim();
  if (s.startsWith("data:image/")) return "data";
  if (s.includes("googleusercontent.com") || s.includes("docs.google.com")) return "google";
  if (/^https?:\/\//i.test(s)) return "external";
  return "library";
}

export function acceptFile(file) {
  if (!file || !(file instanceof Blob)) return { ok: false, reason: "not_a_file" };
  if (!ACCEPTED_MIMES.includes(file.type)) return { ok: false, reason: "bad_type" };
  if (file.size > MAX_UPLOAD_SIZE) return { ok: false, reason: "too_large" };
  return { ok: true };
}

export function dataUrlToFile(dataUrl, defaultName = "screenshot.png") {
  try {
    const parts = dataUrl.split(",");
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "image/png";
    const binary = atob(parts[1]);
    const array = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      array[i] = binary.charCodeAt(i);
    }
    const ext = mime.split("/")[1] || "png";
    const name = defaultName.endsWith(ext) ? defaultName : `${defaultName}.${ext}`;
    return new File([array], name, { type: mime });
  } catch (err) {
    return null;
  }
}
