import { Capacitor, registerPlugin } from "@capacitor/core";
import { saveBlobAsFile, filenameFromContentDisposition } from "../../../lib/browserDownload";

export const NativeFiles = registerPlugin<{
  saveFile(input: { filename: string; mediaType: string; data: string }): Promise<void>;
  uploadFile(input: { url: string; headers: Record<string, string>; data: string }): Promise<void>;
  copyImage(input: { mediaType: string; data: string; label: string }): Promise<void>;
}>("MobileFiles");

/**
 * The file as base64, encoded by the WebView itself in one pass. Building a
 * byte array and a binary string first held the file in memory three times
 * over, which a 50 MB attachment cannot afford (review r-20261118-081025-978715).
 */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("FILE_ENCODING_FAILED"));
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      const comma = url.indexOf(",");
      if (comma < 0) reject(Error("FILE_ENCODING_FAILED"));
      else resolve(url.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

export async function saveMobileResponse(response: Response, fallback: string) {
  const filename = filenameFromContentDisposition(response.headers.get("content-disposition"), fallback).replace(/[\\/\x00-\x1f]/g, "_").slice(0, 160);
  const blob = await response.blob();
  if (blob.size > 64 * 1024 * 1024) throw Error("FILE_SIZE_LIMIT");
  if (!Capacitor.isNativePlatform()) { saveBlobAsFile(blob, filename); return; }
  await NativeFiles.saveFile({ filename, mediaType: blob.type || "application/octet-stream", data: await fileToBase64(blob) });
}
