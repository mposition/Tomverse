import type { MobileLanguage } from "./mobile";

const en = {
  image: "Attached image", preview: "Image preview", save: "Save image", copy: "Copy image",
  saved: "Image saved.", copied: "Image copied.", saveFailed: "Could not save the image.",
  copyFailed: "Could not copy the image.", unavailable: "Image preview unavailable.",
};

export const mobileAttachmentImageCopy: Record<MobileLanguage, typeof en> = {
  en,
  ko: {
    image: "첨부 이미지", preview: "이미지 미리보기", save: "이미지 저장", copy: "이미지 복사",
    saved: "이미지를 저장했어요.", copied: "이미지를 복사했어요.", saveFailed: "이미지를 저장하지 못했어요.",
    copyFailed: "이미지를 복사하지 못했어요.", unavailable: "이미지 미리보기를 불러올 수 없어요.",
  },
  zh: {
    image: "附加图片", preview: "图片预览", save: "保存图片", copy: "复制图片",
    saved: "图片已保存。", copied: "图片已复制。", saveFailed: "无法保存图片。",
    copyFailed: "无法复制图片。", unavailable: "图片预览不可用。",
  },
  "zh-Hant": {
    image: "附加圖片", preview: "圖片預覽", save: "儲存圖片", copy: "複製圖片",
    saved: "圖片已儲存。", copied: "圖片已複製。", saveFailed: "無法儲存圖片。",
    copyFailed: "無法複製圖片。", unavailable: "無法顯示圖片預覽。",
  },
  de: {
    image: "Angehängtes Bild", preview: "Bildvorschau", save: "Bild speichern", copy: "Bild kopieren",
    saved: "Bild gespeichert.", copied: "Bild kopiert.", saveFailed: "Das Bild konnte nicht gespeichert werden.",
    copyFailed: "Das Bild konnte nicht kopiert werden.", unavailable: "Bildvorschau nicht verfügbar.",
  },
  fr: {
    image: "Image jointe", preview: "Aperçu de l’image", save: "Enregistrer l’image", copy: "Copier l’image",
    saved: "Image enregistrée.", copied: "Image copiée.", saveFailed: "Impossible d’enregistrer l’image.",
    copyFailed: "Impossible de copier l’image.", unavailable: "Aperçu de l’image indisponible.",
  },
  es: {
    image: "Imagen adjunta", preview: "Vista previa de imagen", save: "Guardar imagen", copy: "Copiar imagen",
    saved: "Imagen guardada.", copied: "Imagen copiada.", saveFailed: "No se pudo guardar la imagen.",
    copyFailed: "No se pudo copiar la imagen.", unavailable: "Vista previa de imagen no disponible.",
  },
  pt: {
    image: "Imagem anexada", preview: "Pré-visualização da imagem", save: "Guardar imagem", copy: "Copiar imagem",
    saved: "Imagem guardada.", copied: "Imagem copiada.", saveFailed: "Não foi possível guardar a imagem.",
    copyFailed: "Não foi possível copiar a imagem.", unavailable: "Pré-visualização da imagem indisponível.",
  },
};
