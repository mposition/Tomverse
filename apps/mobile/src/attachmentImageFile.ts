import { Capacitor } from "@capacitor/core";
import { NativeFiles, fileToBase64, saveMobileResponse } from "./fileSave";

const extensions = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

export function saveAttachmentImage(blob: Blob) {
  const extension = extensions[blob.type as keyof typeof extensions];
  if (!extension) throw Error("IMAGE_TYPE_UNSUPPORTED");
  return saveMobileResponse(new Response(blob), `tomverse-image.${extension}`);
}

export async function copyAttachmentImage(blob: Blob, image: HTMLImageElement, label: string) {
  if (Capacitor.isNativePlatform()) {
    await NativeFiles.copyImage({ data: await fileToBase64(blob), mediaType: blob.type, label });
    return;
  }
  // Start the clipboard write during the click, including when PNG encoding is asynchronous.
  const png = blob.type === "image/png" ? blob : new Promise<Blob>((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) { reject(Error("IMAGE_COPY_FAILED")); return; }
    context.drawImage(image, 0, 0);
    canvas.toBlob(result => result ? resolve(result) : reject(Error("IMAGE_COPY_FAILED")), "image/png");
  });
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
