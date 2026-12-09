import { Capacitor } from "@capacitor/core";

import { CHAT_MAX_ATTACHMENT_BYTES } from "../../../lib/chatAttachmentLimits";
import { NativeFiles, fileToBase64 } from "./fileSave";

/** Signed R2 uploads carry file bytes only, never a Tomverse credential. */
export function validateMobileUpload(url: string, headers: Record<string, string>) {
  const target = new URL(url);
  if (target.protocol !== "https:" || !/^[a-z0-9-]+\.r2\.cloudflarestorage\.com$/.test(target.hostname) ||
      target.username || target.password || target.port || target.hash || url.length > 8192 ||
      !target.searchParams.has("X-Amz-Signature")) throw Error("UNSAFE_UPLOAD_URL");
  if (Object.keys(headers).length > 12 || Object.entries(headers).some(([key, value]) =>
    !/^(content-type|x-amz-[a-z0-9-]+)$/i.test(key) || value.length > 2048 || /[\r\n]/.test(value))) throw Error("UNSAFE_UPLOAD_HEADERS");
}

export async function uploadMobileFile(url: string, headers: Record<string, string>, file: File) {
  validateMobileUpload(url, headers);
  if (file.size > CHAT_MAX_ATTACHMENT_BYTES) throw Error("FILE_SIZE_LIMIT");
  if (!Capacitor.isNativePlatform()) {
    const response = await fetch(url, { method: "PUT", headers, body: file, credentials: "omit", redirect: "error" });
    if (!response.ok) throw Error("UPLOAD_FAILED");
    return;
  }
  await NativeFiles.uploadFile({ url, headers, data: await fileToBase64(file) });
}
