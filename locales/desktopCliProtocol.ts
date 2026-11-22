import type { Language } from "../lib/language";
import type { CliProtocolCheck } from "../apps/desktop/src/code-execution";

type Copy = Record<CliProtocolCheck["status"], string> & { check: string; cancel: string; catalog: string; access: string };

export const desktopCliProtocolCopy = {
  en: {
    check: "Check local protocol", cancel: "Cancel protocol check", catalog: "Advertised models", access: "Model access requires a connected account.",
    verified: "Protocol verified", unavailable: "A verified CLI file is required.", failed: "The protocol check failed.", cancelled: "Protocol check cancelled.",
  },
  ko: {
    check: "로컬 프로토콜 확인", cancel: "프로토콜 확인 취소", catalog: "CLI가 제공한 모델 목록", access: "모델 사용 권한은 연결한 계정에서 확인합니다.",
    verified: "프로토콜 확인됨", unavailable: "확인된 CLI 파일이 필요합니다.", failed: "프로토콜을 확인하지 못했습니다.", cancelled: "프로토콜 확인을 취소했습니다.",
  },
  zh: {
    check: "检查本地协议", cancel: "取消协议检查", catalog: "CLI 提供的模型", access: "模型访问权限需要通过已连接的账户确认。",
    verified: "协议已验证", unavailable: "需要已验证的 CLI 文件。", failed: "协议检查失败。", cancelled: "协议检查已取消。",
  },
  "zh-Hant": {
    check: "檢查本機通訊協定", cancel: "取消通訊協定檢查", catalog: "CLI 提供的模型", access: "模型存取權限需透過已連線的帳戶確認。",
    verified: "通訊協定已驗證", unavailable: "需要已驗證的 CLI 檔案。", failed: "通訊協定檢查失敗。", cancelled: "已取消通訊協定檢查。",
  },
  fr: {
    check: "Vérifier le protocole local", cancel: "Annuler la vérification", catalog: "Modèles annoncés", access: "L’accès aux modèles nécessite un compte connecté.",
    verified: "Protocole vérifié", unavailable: "Un fichier CLI vérifié est requis.", failed: "Échec de la vérification du protocole.", cancelled: "Vérification du protocole annulée.",
  },
  de: {
    check: "Lokales Protokoll prüfen", cancel: "Protokollprüfung abbrechen", catalog: "Gemeldete Modelle", access: "Der Modellzugriff erfordert ein verbundenes Konto.",
    verified: "Protokoll geprüft", unavailable: "Eine geprüfte CLI-Datei ist erforderlich.", failed: "Die Protokollprüfung ist fehlgeschlagen.", cancelled: "Protokollprüfung abgebrochen.",
  },
  es: {
    check: "Comprobar el protocolo local", cancel: "Cancelar la comprobación", catalog: "Modelos anunciados", access: "El acceso a los modelos requiere una cuenta conectada.",
    verified: "Protocolo verificado", unavailable: "Se requiere un archivo CLI verificado.", failed: "Falló la comprobación del protocolo.", cancelled: "Comprobación del protocolo cancelada.",
  },
  pt: {
    check: "Verificar o protocolo local", cancel: "Cancelar a verificação", catalog: "Modelos anunciados", access: "O acesso aos modelos requer uma conta ligada.",
    verified: "Protocolo verificado", unavailable: "É necessário um ficheiro CLI verificado.", failed: "A verificação do protocolo falhou.", cancelled: "Verificação do protocolo cancelada.",
  },
} satisfies Record<Language, Copy>;
