import type { MobileLanguage } from "./mobile";
// The action is neutral ("Continue"), never "Allow": the permission decision belongs to the OS dialog that follows.
const en = {
  title: "Current location",
  description: "Tomverse can use your approximate location for local answers such as nearby places and weather. While Current location is on, each message shares a fresh approximate location with AI providers. There is no background tracking.",
  control: "Your device asks for permission next. If you allow it, Current location turns on after sign-in. You can turn it off anytime in message tools.",
  proceed: "Continue",
};
export const mobileLocationConsentCopy: Record<MobileLanguage, typeof en> = {
  en,
  ko: { title: "현재 위치", description: "Tomverse는 주변 장소나 날씨처럼 지역에 맞는 답변에 대략적인 위치를 사용할 수 있습니다. ‘현재 위치’가 켜져 있으면 메시지마다 새로 확인한 대략적인 위치를 AI 제공자에게 전달합니다. 백그라운드에서는 추적하지 않습니다.", control: "다음 화면에서 기기가 권한을 묻습니다. 허용하면 로그인 후 ‘현재 위치’가 켜지며, 메시지 도구에서 언제든 끌 수 있습니다.", proceed: "계속" },
  "zh-Hant": { title: "目前位置", description: "Tomverse 可使用大略位置回答附近地點、天氣等在地問題。開啟「目前位置」時，每則訊息會向 AI 供應商分享新取得的大略位置。不會在背景追蹤。", control: "接著裝置會詢問權限。若允許，登入後會開啟「目前位置」，你可隨時在訊息工具中關閉。", proceed: "繼續" },
  zh: { title: "当前位置", description: "Tomverse 可使用大致位置回答附近地点、天气等本地问题。开启“当前位置”时，每条消息会向 AI 提供商分享新获取的大致位置。不会在后台跟踪。", control: "接下来设备会请求权限。若允许，登录后将开启“当前位置”，你可以随时在消息工具中关闭。", proceed: "继续" },
  fr: { title: "Position actuelle", description: "Tomverse peut utiliser votre position approximative pour les lieux proches et la météo. Lorsque la position est activée, chaque message partage une position approximative actualisée avec les fournisseurs IA. Aucun suivi en arrière-plan.", control: "Votre appareil va ensuite demander l’autorisation. Si vous l’accordez, la position s’active après connexion. Vous pouvez la désactiver à tout moment dans les outils du message.", proceed: "Continuer" },
  de: { title: "Aktueller Standort", description: "Tomverse kann Ihren ungefähren Standort für Orte in der Nähe und das Wetter verwenden. Bei aktivem Standort wird mit jeder Nachricht ein neuer ungefährer Standort an KI-Anbieter übermittelt. Keine Ortung im Hintergrund.", control: "Als Nächstes fragt Ihr Gerät nach der Berechtigung. Wenn Sie zustimmen, wird der Standort nach der Anmeldung aktiviert. Sie können ihn jederzeit in den Nachrichtenwerkzeugen ausschalten.", proceed: "Weiter" },
  es: { title: "Ubicación actual", description: "Tomverse puede usar tu ubicación aproximada para lugares cercanos y el tiempo. Cuando está activada, cada mensaje comparte una ubicación aproximada actualizada con los proveedores de IA. No hay seguimiento en segundo plano.", control: "A continuación, tu dispositivo pedirá permiso. Si lo concedes, se activa tras iniciar sesión. Puedes desactivarla en cualquier momento en las herramientas del mensaje.", proceed: "Continuar" },
  pt: { title: "Localização atual", description: "O Tomverse pode usar sua localização aproximada para lugares próximos e o clima. Quando ativada, cada mensagem compartilha uma localização aproximada atualizada com os provedores de IA. Não há rastreamento em segundo plano.", control: "Em seguida, seu dispositivo pedirá permissão. Se você permitir, ela é ativada após entrar na conta. Você pode desativá-la a qualquer momento nas ferramentas da mensagem.", proceed: "Continuar" },
};
