import type { Language } from "@/components/LanguageProvider";
import type { MarketingInfoCopy } from "./MarketingInfoPage";
import { APP_DEFAULTS } from "@/lib/appDefaults";
import { GUEST_MAX_ATTACHMENTS_PER_MESSAGE, GUEST_MAX_ATTACHMENT_BYTES } from "@/lib/guestAttachmentPolicy";
import { CHAT_MAX_ATTACHMENTS_PER_MESSAGE, CHAT_MAX_ATTACHMENT_BYTES, CHAT_MAX_TOTAL_ATTACHMENT_BYTES } from "@/lib/chatAttachmentLimits";

const FAQ_MB = 1024 * 1024;
/** Attachment limits quoted by the FAQ; read from the same constants the composer enforces. */
const L = {
  gf: GUEST_MAX_ATTACHMENTS_PER_MESSAGE,
  gMb: GUEST_MAX_ATTACHMENT_BYTES / FAQ_MB,
  f: CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
  mb: CHAT_MAX_ATTACHMENT_BYTES / FAQ_MB,
  totalMb: CHAT_MAX_TOTAL_ATTACHMENT_BYTES / FAQ_MB,
};

export const infoPages = {
  faq: {
  "ko": {
    "keepWords": true,
    mobileAccordion: true,
    "eyebrow": "FAQ",
    "title": "자주 묻는 질문",
    "description": "채팅(Chat)과 답변 비교(Review)의 차이, 무료 시작, 모델 선택과 크레딧 등 사용 전 궁금한 점을 확인하세요.",
    "sections": [
      {
        "title": "채팅과 답변 비교는 언제 쓰면 좋나요?",
        "body": "한 모델과 질문을 이어가거나 모델 선택의 도움을 받고 싶을 때는 채팅(Chat)을 사용하세요. 같은 질문에 대한 여러 모델의 답변을 읽고 차이와 놓친 조건을 살펴보고 싶을 때는 답변 비교(Review)가 맞습니다."
      },
      {
        "title": "가입 없이 무엇을 해볼 수 있나요?",
        "body": "답변 비교 비회원 체험에는 모델과 일일 크레딧 제한이 적용됩니다. 채팅은 아래 현재 제공 상태가 ‘제공 중’일 때 비회원으로 시작할 수 있습니다. 로그인하지 않은 상태의 체험 화면에서 실제 선택 가능한 모델과 잔여 사용량을 확인하세요. 모델 목록의 ‘이용 시작 플랜’과 현재 상태도 함께 확인할 수 있습니다. 계정에 대화 저장·공유 및 Google Drive 연결은 로그인이 필요합니다.",
        "guestTrialLinks": {
          "available": "현재 비회원 채팅 체험: 제공 중",
          "unavailable": "현재 비회원 채팅 체험: 제공하지 않음",
          "chat": "채팅에서 현재 비회원 모델·사용량 확인",
          "review": "답변 비교에서 현재 비회원 모델·사용량 확인",
          "models": "모델별 이용 시작 플랜 확인"
        }
      },
      {
        "title": "스마트 자동(Smart Adaptive)을 써도 모델을 직접 고를 수 있나요?",
        "body": "직접 모델을 선택하는 방식도 사용할 수 있습니다. 스마트 자동은 질문과 필요한 기능, 모델의 비용·품질을 고려한 선택을 돕는 방식입니다. 실제 이용 가능 모델은 계정과 플랜에 따라 달라집니다."
      },
      {
        "title": "질문 다듬기는 어떻게 작동하나요?",
        "body": "스마트 자동을 켠 채팅에서는 Tomverse가 질문을 더 분명한 문장으로 다듬어 답할 모델에 보냅니다. 화면과 대화 기록에는 직접 쓰신 메시지가 그대로 남습니다. 모든 메시지를 다듬지는 않으며, 모델을 직접 고르면 자동으로 다듬지 않습니다. 문장이 다듬어진 답변에는 ‘자동’ 표시 아래 접힌 ‘Auto가 이해한 메시지’에서 답변이 기준으로 삼은 문장을 볼 수 있습니다. 답변을 받은 직후 화면에서만 보이며, 대화를 다시 열면 표시되지 않습니다."
      },
      {
        "title": "AI 교차검토가 정답을 골라주나요?",
        "body": "AI 교차검토(AI Review)는 제공된 답변의 공통점, 차이, 충돌과 누락을 비교합니다. 답변을 독립적으로 사실검증하거나 정답을 보장하지 않습니다. 추가 확인이 필요한 항목은 원문과 출처를 직접 확인하는 데 활용하세요."
      },
      {
        "title": "모델을 여러 개 쓰면 크레딧도 늘어나나요?",
        "body": "고른 모델마다 크레딧이 듭니다. 질문, 이전 대화, 첨부파일 내용을 합친 입력이 16,000토큰을 넘으면 1.5배, 50,000토큰을 넘으면 2배, 100,000토큰을 넘으면 3배가 붙고, 웹 검색이 실행된 모델은 모델당 8크레딧이 더해집니다. AI 교차검토는 한 번에 보통 8크레딧 안팎이 들고, 완료하지 못하면 돌려받습니다.",
        "link": { "label": "요금제의 크레딧 안내 보기", "href": "/pricing" }
      },
      {
        "title": "파일을 첨부하면 어디에서 처리하나요?",
        "body": "선택한 AI 제공자는 답변에 필요한 파일 또는 발췌 내용을 처리합니다. 잠금과 비공개 저장은 접근 제어에 관한 기능이며 공급자 처리를 없애는 기능은 아닙니다. 최신 보관·삭제 범위는 안전 안내와 개인정보 처리방침에서 확인하세요. 글자를 읽을 수 없는 스캔 PDF는 글자를 읽기 위해 Mistral AI의 OCR 서비스로 보냅니다.",
        "links": [
          { "label": "안전한 데이터 처리", "href": "/safety/security-privacy" },
          { "label": "개인정보 처리방침", "href": "/privacy" }
        ]
      },
      {
        "title": "무료 AI 하나를 쓰고 있는데, Tomverse가 필요한가요?",
        "body": "간단한 질문만 한다면 지금 쓰는 도구로 충분할 수도 있습니다. 모델을 바꿔가며 쓰거나 같은 질문의 답변을 비교하고, 자료와 대화를 다시 활용하고 싶을 때 Tomverse의 가치가 커집니다. 먼저 체험한 뒤 필요한 사용량과 기능에 맞춰 선택하세요."
      },
      {
        "title": "답변 비교에서 몇 개 모델을 비교할 수 있나요?",
        "body": "같은 질문에 최대 3개 모델의 답변을 나란히 읽을 수 있습니다. 비교할 모델은 이용 가능한 목록에서 직접 선택하며, 선택한 각 모델의 사용량이 반영됩니다."
      },
      {
        "title": "대화를 저장하거나 다른 사람에게 공유할 수 있나요?",
        "body": "로그인하면 대화를 저장하고 지원되는 공유·다운로드 기능을 사용할 수 있습니다. 공유 링크에는 공유 당시의 내용이 읽기 전용으로 표시되며 이후 메시지는 자동으로 추가되지 않습니다. 잠긴 대화는 공유 전에 잠금 해제 확인이 필요합니다."
      },
      {
        "title": "나만의 AI 어시스턴트를 만들 수 있나요?",
        "body": "제공되는 환경에서는 로그인하면 내 지시문과 모델, 지식 파일로 AI 어시스턴트를 만들고 그 어시스턴트로 대화를 시작할 수 있습니다. 어시스턴트는 내 계정에서만 쓰이며 공유되거나 목록에 공개되지 않습니다. 만들 수 있는 개수는 계정에 따라 다릅니다."
      },
      {
        "title": "다른 AI 서비스의 대화를 가져올 수 있나요?",
        "body": "제공되는 환경에서는 로그인하면 ChatGPT, Claude, Gemini의 데이터 내보내기 파일(Gemini는 Google Takeout)이나 Perplexity 스레드의 Markdown(.md) 파일로 과거 대화를 가져오고, Tomverse에서 대화를 이어갈 수 있습니다. 과거 대화의 맥락과 사용자가 승인한 기억·답변 스타일을 참고합니다. 새 답변은 현재 선택한 Tomverse 모델이 생성하므로 원래 AI 서비스와 동일하지 않을 수 있습니다."
      },
      {
        "title": "이미지도 만들 수 있나요?",
        "body": "로그인하면 채팅에 원하는 이미지를 적어 보내거나, 이미지 화면에서 한 번 설명하고 여러 이미지 모델의 결과를 나란히 비교할 수 있습니다. 첨부한 사진을 말로 고칠 수도 있습니다. 이미지 화면에서는 생성 전에 모델별 크레딧이 보이고, 채팅에서 이미지로 답할 때는 확인 없이 이미지 크레딧이 쓰입니다."
      },
      {
        "title": "내 파일에 대해 질문할 수 있나요?",
        "body": `제공되는 환경에서는 파일을 첨부하거나 로그인 후 Google Drive에서 파일을 골라 그 내용에 대해 질문할 수 있습니다. 로그인하지 않으면 메시지당 ${L.gf}개·${L.gMb}MB, 로그인하면 메시지당 ${L.f}개·파일당 ${L.mb}MB·합계 ${L.totalMb}MB까지 올릴 수 있으며, 한도는 플랜이 아니라 로그인 여부로 다릅니다. 첨부한 사진·PDF·엑셀을 다른 형식으로 바꾸거나 합치고 나누는 일도 말로 요청할 수 있습니다.`
      },
      {
        "title": "답변 비교의 간편과 전문가는 무엇이 다른가요?",
        "body": "답변 비교에는 두 가지 모드가 있습니다. 간편은 AI가 처음인 분을 위한 모드로, 답을 받을 회사만 고르면 제공되는 환경에서 Tomverse가 질문마다 모델을 골라 드립니다. 전문가는 모델마다 무엇을 잘하는지 아는 분을 위한 모드로, 비교할 모델을 직접 고르고 Deep Research와 이미지 모델도 직접 정합니다."
      },
      {
        "title": "Claude Code나 Codex에서 Tomverse를 쓸 수 있나요?",
        "body": "Pro 이상에서 쓸 수 있습니다. 설정의 API 키 화면에서 키(tvk_로 시작)를 만들어 Claude Code, Codex, Cursor 같은 코딩 도구에 연결하면 같은 크레딧으로 모델을 씁니다. Claude Code와 Codex는 각자 공급자(Claude, OpenAI)의 모델만 쓰고, Cursor 같은 OpenAI 호환 도구는 모든 공급자의 모델을 쓸 수 있습니다.",
        "link": { "label": "개발자 페이지 보기", "href": "/developers" }
      },
      {
        "title": "웹 검색을 켜면 크레딧이 더 드나요?",
        "body": "웹 검색이 실제로 실행된 모델마다 8크레딧이 더해집니다(검색 횟수와 상관없이 같음). 검색하지 않은 모델은 돌려받고, Perplexity 모델은 추가 크레딧이 없습니다."
      }
    ],
    "cta": {
      "label": "처음 시작하기",
      "href": "/support/help-centre"
    }
  },
  "en": {
    mobileAccordion: true,
    "eyebrow": "FAQ",
    "title": "Frequently asked questions",
    "description": "Find answers about Chat and Review, getting started free, model selection and credits.",
    "sections": [
      {
        "title": "When should I use Chat or Review?",
        "body": "Use Chat to continue a conversation with one model or get help choosing one. Use Review to compare answers to the same question and examine differences and missing conditions."
      },
      {
        "title": "What can I try without an account?",
        "body": `Try Review without signing in and compare up to ${APP_DEFAULTS.maxGuestSelectedModels} eligible guest models. You can also try Chat when guest access is offered on the start screen.`,
        "bullets": [
          `The default guest allowance is ${APP_DEFAULTS.maxGuestMessages} credits per UTC day and ${APP_DEFAULTS.maxGuestMonthlyCredits} per UTC month, shared across selected models. Model and tool choices affect credit use; the workspace shows your current balance and limits.`,
          "Guest conversations stay in this browser. Sign in to save conversations to your account or create share links.",
          `Guests can attach ${GUEST_MAX_ATTACHMENTS_PER_MESSAGE} supported local file per message, up to ${GUEST_MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB. Guest uploads are temporary and are not included in saving, sharing or exports.`,
          "Sign in to connect Google Drive. Available file types and tools are shown in the workspace."
        ]
      },
      {
        "title": "Can I choose a model myself with Smart Adaptive?",
        "body": "You can also select a model yourself. Smart Adaptive helps with selection based on your question, required capabilities, cost and quality. Available models depend on your account and plan."
      },
      {
        "title": "How does question refinement work?",
        "body": "In Chat with Smart Adaptive on, Tomverse refines your question into a clearer one before sending it to the model that answers. The screen and conversation history keep the message exactly as you wrote it. Not every message is refined, and choosing a model yourself turns off automatic refinement. When the question was refined, the reply carries an Auto label with a collapsed “How Auto read your message” under it, showing the sentence the answer was based on. It shows only on screen right after the answer arrives, not when you reopen the conversation."
      },
      {
        "title": "Does AI Review choose the correct answer?",
        "body": "AI Review compares agreements, differences, conflicts and omissions in the supplied answers. It does not independently fact-check them or guarantee a correct answer. Use the flagged points to guide your own source checks."
      },
      {
        "title": "Does using more models use more credits?",
        "body": "Each model you select uses credits. Your question, earlier conversation and attached file content together count as input length: over 16,000 tokens multiplies a model’s credits by 1.5, over 50,000 by 2 and over 100,000 by 3, and each model that runs a web search adds 8 credits. AI Review usually takes around 8 credits per run, and the credits are returned if it cannot finish."
      },
      {
        "title": "Where are attached files processed?",
        bodyLinks: [{ text: "safety information", href: "/safety" }, { text: "privacy policy", href: "/privacy" }],
        "body": "The selected AI provider processes the file or excerpts needed to answer. Locks and private storage control access; they do not remove provider processing. See the safety information and privacy policy for current retention and deletion details. Scanned PDFs whose text cannot be read are sent to Mistral AI's OCR service to read the text."
      },
      {
        "title": "I already use a free AI. Why try Tomverse?",
        "body": "Your current tool may be enough for simple questions. Tomverse is useful when you want to switch models, compare answers to the same question or reuse your material and conversations. Try it first and choose based on your needs."
      },
      {
        "title": "How many models can I compare in Review?",
        "body": "Read up to three model answers to the same question side by side. Choose from the models available to you; usage from each selected model is counted."
      },
      {
        "title": "Can I save or share a conversation?",
        "body": "Sign in to save conversations and use supported sharing and download features. A share link shows a read-only snapshot from the time of sharing; later messages are not added automatically. Locked conversations require verification before sharing."
      },
      {
        "title": "Can I set up my own AI assistant?",
        "body": "Where available, sign in to create an AI assistant with your own instructions, a model and knowledge files, then start conversations with it. Assistants are private to your account and are not shared or listed. How many you can create depends on your account."
      },
      {
        "title": "Can I bring conversations from another AI service?",
        "body": "Where available, sign in to import past conversations from ChatGPT, Claude or Gemini (Google Takeout) using the official data export, or from a Perplexity thread exported as Markdown (.md), then continue a conversation in Tomverse. We draw on the context of your past conversations and the memories and answer style you have approved. New answers are generated by the Tomverse model you have selected, so they may differ from the original AI service."
      },
      {
        "title": "Can I create images?",
        "body": "Where available, sign in to send Chat a description of the image you want, or describe it once on the image screen and compare the results of several image models side by side. You can also edit an attached photo by describing the change. The image screen shows each model's credits before you generate; when Chat answers with an image, the image credits are used without a confirmation step."
      },
      {
        "title": "Can I ask about my own files?",
        "body": `Where available, attach a file, or choose one from Google Drive after signing in, and ask questions about it. Without signing in you can attach ${L.gf} file of up to ${L.gMb} MB per message; signed in, up to ${L.f} files per message, ${L.mb} MB each and ${L.totalMb} MB in total. The limits depend on whether you are signed in, not on your plan. You can also ask in plain words to convert, merge or split attached photos, PDFs and spreadsheets.`
      },
      {
        "title": "What is the difference between Easy and Professional in Review?",
        "body": "Review has two modes. Easy is for people new to AI: pick the companies you want answers from, and Tomverse chooses a model for each question, where available. Professional is for people who know what each model is good at: choose the exact models yourself, and decide on Deep Research and image models too."
      },
      {
        "title": "Can I use Tomverse in Claude Code or Codex?",
        "body": "Yes, on Pro or higher. Create a key (starting with tvk_) under API keys in Settings and connect it to a coding tool such as Claude Code, Codex or Cursor; models then use the same credits. Claude Code and Codex use only their own provider's models (Claude and OpenAI), while OpenAI-compatible tools such as Cursor can use models from every provider.",
        "link": { "label": "See the developer page", "href": "/developers" }
      },
      {
        "title": "Does turning on web search use more credits?",
        "body": "Each model that actually runs a web search adds 8 credits, no matter how many searches it makes. Models that did not search get the 8 credits back, and Perplexity models have no extra charge."
      }
    ],
    "cta": {
      "label": "Getting started",
      "href": "/support/help-centre"
    }
  },
  "zh": {
    "eyebrow": "FAQ",
    "title": "常见问题",
    "description": "了解 Chat 与 Review 的区别、免费体验、模型选择与积分。",
    "sections": [
      {
        "title": "什么时候用 Chat，什么时候用 Review？",
        "body": "想与一个模型持续对话或获得选择帮助时用 Chat。想比较同一问题的多个回答、查看差异与遗漏条件时用 Review。"
      },
      {
        "title": "无需注册可以体验什么？",
        "body": "Review 可无需注册先体验。Chat 在提供访客体验的环境中可使用。访客模型与用量有限制，保存、分享及文件条件请查看屏幕说明。"
      },
      {
        "title": "使用 Smart Adaptive 时还能手动选模型吗？",
        "body": "也可以手动选择模型。Smart Adaptive 根据问题、所需功能、费用与质量帮助选择。可用模型取决于账户与套餐。"
      },
      {
        "title": "提问优化是如何工作的？",
        "body": "在开启 Smart Adaptive 的 Chat 中，Tomverse 会把你的问题整理得更清晰，再发送给负责回答的模型。界面和对话记录中保留的仍是你写的原始消息。不会优化每一条消息；自己选择模型时不会自动优化。如果问题被优化过，回答下方的“自动”标记旁有一个折叠的“Auto 对你消息的理解”，可查看回答所依据的语句。它只在刚收到回答时的画面中显示，重新打开对话后不再显示。"
      },
      {
        "title": "AI Review 会选出正确答案吗？",
        "body": "AI Review 比较所提供回答的共识、差异、冲突与遗漏，不进行独立事实核验，也不保证正确答案。可根据待核实项自行查看原文与来源。"
      },
      {
        "title": "使用多个模型会消耗更多积分吗？",
        "body": "每个所选模型都会消耗积分。当前问题、之前的对话和附件内容合计为输入长度：超过 16,000 token 按 1.5 倍、超过 50,000 token 按 2 倍、超过 100,000 token 按 3 倍计算；运行了网页搜索的模型每个额外增加 8 积分。AI Review 每次运行通常约 8 积分，若未能完成会退还。"
      },
      {
        "title": "附加文件会在哪里处理？",
        "body": "所选 AI 提供商会处理回答所需的文件或摘录。锁定与私有存储用于访问控制，不代表没有供应商处理。当前保留与删除范围请查看安全说明及隐私政策。无法读取文字的扫描版 PDF 会发送到 Mistral AI 的 OCR 服务以识别文字。"
      },
      {
        "title": "我已经在用免费 AI，为什么还要试 Tomverse？",
        "body": "如果只问简单问题，现有工具可能已经够用。需要切换模型、比较同一问题的回答，或再次使用资料与对话时，Tomverse 更有帮助。先体验，再按需要选择。"
      },
      {
        "title": "Review 可以比较多少个模型？",
        "body": "可以并排阅读最多三个模型对同一问题的回答。请从可用列表选择模型，每个所选模型的用量都会计算。"
      },
      {
        "title": "可以保存或分享对话吗？",
        "body": "登录后可以保存对话并使用支持的分享和下载功能。链接显示分享时的只读快照，后续消息不会自动加入。锁定对话在分享前需要验证解锁。"
      },
      {
        "title": "可以创建自己的 AI 助手吗？",
        "body": "在提供该功能的环境中，登录后可以用你自己的指令、模型和知识文件创建 AI 助手，并用它开始对话。助手仅在你的账户中使用，不会被分享或公开列出。可创建的数量取决于你的账户。"
      },
      {
        "title": "可以导入其他 AI 服务的对话吗？",
        "body": "在提供该功能的环境中，登录后可以通过官方数据导出文件导入 ChatGPT、Claude、Gemini（Google Takeout）的历史对话（Perplexity 的对话串可用 Markdown (.md) 文件导入），并在 Tomverse 中继续对话。我们会参考你过往对话的上下文，以及你认可的记忆和回答风格。新回答由你当前选择的 Tomverse 模型生成，可能与原 AI 服务不同。"
      },
      {
        "title": "可以生成图像吗？",
        "body": "在提供该功能的环境中，登录后可以在 Chat 中直接描述想要的图像，或在图像页面只描述一次，并将多个图像模型的结果并排比较。也可以用文字修改已附加的照片。图像页面会在生成前显示各模型的积分；在 Chat 中以图像回答时，会直接扣除图像积分，不再确认。"
      },
      {
        "title": "可以就自己的文件提问吗？",
        "body": `在提供该功能的环境中，附加文件或登录后从 Google Drive 选择文件，即可就文件内容提问。未登录时每条消息可附加 ${L.gf} 个、最大 ${L.gMb}MB 的文件；登录后每条消息最多 ${L.f} 个，每个 ${L.mb}MB，合计 ${L.totalMb}MB。限制取决于是否登录，而不是套餐。也可以直接用文字要求把附加的照片、PDF、表格转换成其他格式，或合并、拆分。`
      },
      {
        "title": "Review 中的 Easy 和 Professional 有什么区别？",
        "body": "Review 有两种模式。Easy 适合刚接触 AI 的人：选择想获得回答的公司，在提供该功能的环境中，Tomverse 会为每个问题选择模型。Professional 适合了解各个模型擅长什么的人：自己选择要比较的具体模型，并自行决定是否使用 Deep Research 和图像模型。"
      },
      {
        "title": "可以在 Claude Code 或 Codex 中使用 Tomverse 吗？",
        "body": "可以，需要 Pro 或更高套餐。在设置的 API 密钥页面创建密钥（以 tvk_ 开头），连接到 Claude Code、Codex、Cursor 等编程工具，即可使用同一份积分。Claude Code 和 Codex 只使用各自供应商（Claude、OpenAI）的模型，而 Cursor 等兼容 OpenAI 的工具可以使用所有供应商的模型。",
        "link": { "label": "查看开发者页面", "href": "/developers" }
      },
      {
        "title": "开启网页搜索会多消耗积分吗？",
        "body": "每个实际执行了网页搜索的模型会额外增加 8 积分，与搜索次数无关。没有搜索的模型会退还这 8 积分，Perplexity 模型不另外收费。"
      }
    ],
    "cta": {
      "label": "开始使用",
      "href": "/support/help-centre"
    }
  },
  "zh-Hant": {
    "eyebrow": "FAQ",
    "title": "常見問題",
    "description": "了解 Chat 與 Review 的差異、免費體驗、模型選擇與點數。",
    "sections": [
      {
        "title": "什麼時候用 Chat，什麼時候用 Review？",
        "body": "想與一個模型持續對話或取得選擇協助時，用 Chat。想比較同一問題的多個回答、查看差異與遺漏條件時，用 Review。"
      },
      {
        "title": "無需註冊可以體驗什麼？",
        "body": "Review 可無需註冊先體驗。Chat 在提供訪客體驗的環境中可以使用。訪客可用的模型與用量有限制，儲存、分享及檔案的條件請查看畫面說明。"
      },
      {
        "title": "使用 Smart Adaptive 時還能手動選模型嗎？",
        "body": "也可以手動選擇模型。Smart Adaptive 會依問題、所需功能、費用與品質協助選擇。可用的模型取決於帳戶與方案。"
      },
      {
        "title": "提問優化是如何運作的？",
        "body": "在開啟 Smart Adaptive 的 Chat 中，Tomverse 會把你的問題整理得更清楚，再傳送給負責回答的模型。畫面與對話紀錄中保留的仍是你寫的原始訊息。並非每則訊息都會優化；自行選擇模型時不會自動優化。如果問題經過優化，回答下方的「自動」標記旁有一個可收合的「Auto 對你訊息的理解」，可查看回答所依據的語句。它只在剛收到回答時的畫面中顯示，重新開啟對話後不再顯示。"
      },
      {
        "title": "AI Review 會選出正確答案嗎？",
        "body": "AI Review 會比較所提供回答的共識、差異、衝突與遺漏，不進行獨立的事實查證，也不保證答案正確。可依待查證的項目，自行查看原文與來源。"
      },
      {
        "title": "使用多個模型會消耗更多點數嗎？",
        "body": "每個所選模型都會使用點數。目前的問題、先前的對話與附件內容合計為輸入長度：超過 16,000 token 依 1.5 倍、超過 50,000 token 依 2 倍、超過 100,000 token 依 3 倍計算；實際執行網路搜尋的模型每個額外增加 8 點數。AI Review 每次執行通常約 8 點數，若未能完成會退還。"
      },
      {
        "title": "附加檔案會在哪裡處理？",
        "body": "所選的 AI 供應商會處理回答所需的檔案或摘錄。鎖定與私有儲存用於存取控制，並不代表沒有供應商處理。目前的保留與刪除範圍，請查看安全說明及隱私權政策。無法讀取文字的掃描版 PDF 會傳送到 Mistral AI 的 OCR 服務以辨識文字。"
      },
      {
        "title": "我已經在用免費 AI，為什麼還要試 Tomverse？",
        "body": "如果只問簡單的問題，現有工具可能已經夠用。需要切換模型、比較同一問題的回答，或再次使用資料與對話時，Tomverse 會更有幫助。先體驗，再依需要選擇。"
      },
      {
        "title": "Review 可以比較多少個模型？",
        "body": "可以並排閱讀最多三個模型對同一問題的回答。請從可用清單中選擇模型，每個所選模型的用量都會計算。"
      },
      {
        "title": "可以儲存或分享對話嗎？",
        "body": "登入後可以儲存對話，並使用支援的分享和下載功能。連結會顯示分享當時的唯讀快照，之後的訊息不會自動加入。鎖定的對話在分享前需要驗證解鎖。"
      },
      {
        "title": "可以建立自己的 AI 助理嗎？",
        "body": "在提供此功能的環境中，登入後可以用你自己的指令、模型和知識檔案建立 AI 助理，並用它開始對話。助理僅在你的帳戶中使用，不會被分享或公開列出。可建立的數量取決於你的帳戶。"
      },
      {
        "title": "可以匯入其他 AI 服務的對話嗎？",
        "body": "在提供此功能的環境中，登入後可以透過官方資料匯出檔案匯入 ChatGPT、Claude、Gemini（Google Takeout）的過往對話（Perplexity 的討論串可用 Markdown (.md) 檔案匯入），並在 Tomverse 中繼續對話。我們會參考你過往對話的脈絡，以及你認可的記憶和回答風格。新回答由你目前選擇的 Tomverse 模型產生，可能與原 AI 服務不同。"
      },
      {
        "title": "可以產生圖像嗎？",
        "body": "在提供此功能的環境中，登入後可以在 Chat 中直接描述想要的圖像，或在圖像頁面只描述一次，並將多個圖像模型的結果並排比較。也可以用文字修改已附加的照片。圖像頁面會在產生前顯示各模型的點數；在 Chat 中以圖像回答時，會直接扣除圖像點數，不再確認。"
      },
      {
        "title": "可以針對自己的檔案提問嗎？",
        "body": `在提供此功能的環境中，附加檔案或登入後從 Google Drive 選擇檔案，就能針對檔案內容提問。未登入時每則訊息可附加 ${L.gf} 個、最大 ${L.gMb}MB 的檔案；登入後每則訊息最多 ${L.f} 個，每個 ${L.mb}MB，合計 ${L.totalMb}MB。限制取決於是否登入，而不是方案。也可以直接用文字要求把附加的照片、PDF、試算表轉換成其他格式，或合併、拆分。`
      },
      {
        "title": "Review 中的 Easy 與 Professional 有什麼不同？",
        "body": "Review 有兩種模式。Easy 適合剛接觸 AI 的人：選擇想獲得回答的公司，在提供此功能的環境中，Tomverse 會為每個問題挑選模型。Professional 適合了解各個模型擅長什麼的人：自行選擇要比較的具體模型，並自行決定是否使用 Deep Research 與圖像模型。"
      },
      {
        "title": "可以在 Claude Code 或 Codex 中使用 Tomverse 嗎？",
        "body": "可以，需要 Pro 或更高方案。在設定的 API 金鑰頁面建立金鑰（以 tvk_ 開頭），連接到 Claude Code、Codex、Cursor 等程式開發工具，即可使用同一份點數。Claude Code 與 Codex 只使用各自供應商（Claude、OpenAI）的模型，而 Cursor 等相容 OpenAI 的工具可以使用所有供應商的模型。",
        "link": { "label": "查看開發者頁面", "href": "/developers" }
      },
      {
        "title": "開啟網路搜尋會多使用點數嗎？",
        "body": "每個實際執行了網路搜尋的模型會額外增加 8 點數，與搜尋次數無關。沒有搜尋的模型會退還這 8 點數，Perplexity 模型不另外加收。"
      }
    ],
    "cta": {
      "label": "開始使用",
      "href": "/support/help-centre"
    }
  },
  "fr": {
    "eyebrow": "FAQ",
    "title": "Questions fréquentes",
    "description": "Découvrez les réponses sur Chat et Review, le démarrage gratuit, le choix des modèles et les crédits.",
    "sections": [
      {
        "title": "Quand utiliser Chat ou Review ?",
        "body": "Utilisez Chat pour dialoguer avec un modèle ou être aidé dans le choix. Utilisez Review pour comparer les réponses à une même question et examiner différences et conditions oubliées."
      },
      {
        "title": "Que puis-je essayer sans compte ?",
        "body": "Essayez Review sans compte. Chat en mode invité est accessible lorsqu’il est proposé. Les modèles et l’usage invité ont des limites ; consultez les conditions affichées pour les fichiers, l’enregistrement et le partage."
      },
      {
        "title": "Puis-je choisir moi-même le modèle ?",
        "body": "Vous pouvez aussi choisir un modèle vous-même. Smart Adaptive tient compte de la question, des fonctions, du coût et de la qualité. Les modèles accessibles dépendent du compte et de l’offre."
      },
      {
        "title": "Comment fonctionne la reformulation des questions ?",
        "body": "Dans Chat avec Smart Adaptive activé, Tomverse reformule votre question de façon plus claire avant de l’envoyer au modèle qui répond. L’écran et l’historique conservent votre message tel que vous l’avez écrit. Tous les messages ne sont pas reformulés, et choisir vous-même un modèle désactive la reformulation automatique. Lorsque la question a été reformulée, la réponse porte la mention « Automatique » avec, dessous, un volet replié « Comment Auto a lu votre message » qui montre la phrase sur laquelle la réponse s’appuie. Il n’apparaît à l’écran que juste après l’arrivée de la réponse, pas quand vous rouvrez la conversation."
      },
      {
        "title": "AI Review choisit-il la bonne réponse ?",
        "body": "AI Review compare accords, différences, conflits et omissions dans les réponses fournies. Il ne vérifie pas indépendamment les faits et ne garantit pas la bonne réponse. Utilisez les points signalés pour consulter les sources."
      },
      {
        "title": "Plusieurs modèles consomment-ils plus de crédits ?",
        "body": "Chaque modèle sélectionné consomme des crédits. Votre question, la conversation précédente et le contenu des pièces jointes comptent ensemble dans la longueur d’entrée : au-delà de 16 000 tokens, l’usage est multiplié par 1,5, au-delà de 50 000 par 2 et au-delà de 100 000 par 3, et chaque modèle qui effectue une recherche web ajoute 8 crédits. Une exécution d’AI Review coûte en général environ 8 crédits, restitués si elle ne peut pas aboutir."
      },
      {
        "title": "Où sont traités les fichiers joints ?",
        "body": "Le fournisseur choisi traite le fichier ou les extraits nécessaires. Verrouillage et stockage privé contrôlent l’accès, sans supprimer le traitement par le fournisseur. Consultez les informations de sécurité et de confidentialité pour la conservation et la suppression. Les PDF numérisés dont le texte est illisible sont envoyés au service OCR de Mistral AI pour en lire le texte."
      },
      {
        "title": "J’utilise déjà une IA gratuite. Pourquoi essayer Tomverse ?",
        "body": "Votre outil actuel peut suffire pour les questions simples. Tomverse est utile pour changer de modèle, comparer les réponses ou réutiliser documents et conversations. Essayez avant de choisir selon vos besoins."
      },
      {
        "title": "Combien de modèles puis-je comparer dans Review ?",
        "body": "Lisez jusqu’à trois réponses à une même question côte à côte. Choisissez parmi les modèles accessibles ; l’usage de chaque modèle est compté."
      },
      {
        "title": "Puis-je enregistrer ou partager une conversation ?",
        "body": "Connectez-vous pour enregistrer et utiliser les fonctions de partage et de téléchargement disponibles. Le lien montre un instantané en lecture seule ; les messages ultérieurs ne s’y ajoutent pas. Une conversation verrouillée doit être déverrouillée avant partage."
      },
      {
        "title": "Puis-je créer mon propre assistant IA ?",
        "body": "Là où c’est proposé, connectez-vous pour créer un assistant IA avec vos propres instructions, un modèle et des fichiers de connaissances, puis démarrer des conversations avec lui. Les assistants restent privés à votre compte et ne sont ni partagés ni répertoriés. Le nombre possible dépend de votre compte."
      },
      {
        "title": "Puis-je importer des conversations d’un autre service d’IA ?",
        "body": "Là où c’est proposé, connectez-vous pour importer vos conversations passées de ChatGPT, Claude ou Gemini (Google Takeout) à partir de leur export de données officiel, ou d’un fil Perplexity exporté en Markdown (.md), puis poursuivre une conversation dans Tomverse. Nous nous appuyons sur le contexte de vos conversations passées ainsi que sur les souvenirs et le style de réponse que vous avez approuvés. Les nouvelles réponses sont générées par le modèle Tomverse sélectionné et peuvent donc différer du service d’IA d’origine."
      },
      {
        "title": "Puis-je créer des images ?",
        "body": "Là où c’est proposé, connectez-vous pour décrire dans Chat l’image souhaitée, ou la décrire une seule fois sur l’écran d’images et comparer côte à côte les résultats de plusieurs modèles d’image. Vous pouvez aussi modifier une photo jointe en décrivant le changement. L’écran d’images affiche les crédits de chaque modèle avant la génération ; quand Chat répond par une image, les crédits d’image sont utilisés sans étape de confirmation."
      },
      {
        "title": "Puis-je poser des questions sur mes fichiers ?",
        "body": `Là où c’est proposé, joignez un fichier, ou choisissez-en un dans Google Drive après connexion, et posez des questions sur son contenu. Sans connexion, vous pouvez joindre ${L.gf} fichier de ${L.gMb} Mo maximum par message ; connecté, jusqu’à ${L.f} fichiers par message, ${L.mb} Mo chacun et ${L.totalMb} Mo au total. Les limites dépendent de la connexion, pas de l’offre. Vous pouvez aussi demander en langage courant de convertir, fusionner ou diviser des photos, PDF et feuilles de calcul joints.`
      },
      {
        "title": "Quelle est la différence entre Easy et Professional dans Review ?",
        "body": "Review propose deux modes. Easy s’adresse aux personnes qui découvrent l’IA : choisissez les entreprises dont vous voulez les réponses et, là où c’est proposé, Tomverse choisit un modèle pour chaque question. Professional s’adresse aux personnes qui savent ce que chaque modèle fait bien : choisissez vous-même les modèles exacts et décidez aussi de Deep Research et des modèles d’image."
      },
      {
        "title": "Puis-je utiliser Tomverse dans Claude Code ou Codex ?",
        "body": "Oui, à partir de l’offre Pro. Créez une clé (commençant par tvk_) dans les clés API des réglages et connectez-la à un outil de codage comme Claude Code, Codex ou Cursor ; les modèles utilisent alors les mêmes crédits. Claude Code et Codex n’utilisent que les modèles de leur propre fournisseur (Claude et OpenAI), tandis que les outils compatibles OpenAI comme Cursor peuvent utiliser les modèles de tous les fournisseurs.",
        "link": { "label": "Voir la page développeurs", "href": "/developers" }
      },
      {
        "title": "Activer la recherche web consomme-t-il plus de crédits ?",
        "body": "Chaque modèle qui effectue réellement une recherche web ajoute 8 crédits, quel que soit le nombre de recherches. Les modèles qui n’ont pas cherché récupèrent ces 8 crédits, et les modèles Perplexity n’entraînent aucun supplément."
      }
    ],
    "cta": {
      "label": "Bien commencer",
      "href": "/support/help-centre"
    }
  },
  "de": {
    "eyebrow": "FAQ",
    "title": "Häufige Fragen",
    "description": "Antworten zu Chat und Review, kostenlosem Einstieg, Modellwahl und Credits.",
    "sections": [
      {
        "title": "Wann nutze ich Chat oder Review?",
        "body": "Nutzen Sie Chat für ein Gespräch mit einem Modell oder Auswahlhilfe. Review hilft beim Vergleich derselben Frage und beim Prüfen von Unterschieden und fehlenden Bedingungen."
      },
      {
        "title": "Was kann ich ohne Konto ausprobieren?",
        "body": "Testen Sie Review ohne Konto. Gast-Chat ist dort verfügbar, wo er angeboten wird. Modell- und Nutzungslimits gelten; beachten Sie die Hinweise zu Speichern, Teilen und Dateien."
      },
      {
        "title": "Kann ich das Modell selbst wählen?",
        "body": "Sie können ein Modell selbst wählen. Smart Adaptive berücksichtigt Frage, Funktionen, Kosten und Qualität. Verfügbare Modelle hängen von Konto und Tarif ab."
      },
      {
        "title": "Wie funktioniert die Optimierung von Fragen?",
        "body": "In Chat mit aktiviertem Smart Adaptive formuliert Tomverse Ihre Frage klarer, bevor sie an das antwortende Modell geht. Bildschirm und Unterhaltungsverlauf behalten Ihre Nachricht unverändert. Nicht jede Nachricht wird umformuliert; wenn Sie ein Modell selbst wählen, entfällt die automatische Umformulierung. Wurde die Frage umformuliert, trägt die Antwort die Kennzeichnung „Automatisch“ mit einem eingeklappten „So hat Auto Ihre Nachricht gelesen“, das den Satz zeigt, auf den sich die Antwort stützt. Das erscheint nur direkt nach dem Eintreffen der Antwort, nicht beim erneuten Öffnen der Unterhaltung."
      },
      {
        "title": "Wählt AI Review die richtige Antwort?",
        "body": "AI Review vergleicht Gemeinsamkeiten, Unterschiede, Konflikte und Lücken der Antworten. Es prüft Fakten nicht unabhängig und garantiert keine richtige Antwort. Nutzen Sie die Hinweise für eigene Quellenprüfungen."
      },
      {
        "title": "Verbrauchen mehrere Modelle mehr Credits?",
        "body": "Jedes gewählte Modell verbraucht Credits. Ihre Frage, der bisherige Verlauf und der Inhalt von Anhängen zählen zusammen zur Eingabelänge: Über 16.000 Tokens wird der Verbrauch mit 1,5, über 50.000 mit 2 und über 100.000 mit 3 multipliziert; jedes Modell, das eine Websuche ausführt, kostet zusätzlich 8 Credits. Ein AI-Review-Lauf kostet meist etwa 8 Credits und wird zurückerstattet, wenn er nicht abgeschlossen werden kann."
      },
      {
        "title": "Wo werden Anhänge verarbeitet?",
        "body": "Der gewählte Anbieter verarbeitet nötige Dateien oder Auszüge. Sperren und private Speicherung steuern den Zugriff, verhindern aber nicht die Anbieter-Verarbeitung. Aktuelle Aufbewahrungs- und Löschdetails stehen in den Sicherheits- und Datenschutzinformationen. Gescannte PDFs, deren Text nicht lesbar ist, werden zum Auslesen an den OCR-Dienst von Mistral AI gesendet."
      },
      {
        "title": "Ich nutze schon eine kostenlose KI. Warum Tomverse testen?",
        "body": "Für einfache Fragen kann Ihr bisheriges Werkzeug ausreichen. Tomverse hilft beim Modellwechsel, Antwortvergleich und Wiederverwenden von Material und Gesprächen. Testen Sie es und wählen Sie nach Bedarf."
      },
      {
        "title": "Wie viele Modelle kann ich in Review vergleichen?",
        "body": "Lesen Sie bis zu drei Antworten auf dieselbe Frage nebeneinander. Wählen Sie aus den verfügbaren Modellen; der Verbrauch jedes Modells wird berücksichtigt."
      },
      {
        "title": "Kann ich Gespräche speichern oder teilen?",
        "body": "Melden Sie sich an, um Gespräche zu speichern und unterstützte Freigabe- und Downloadfunktionen zu nutzen. Der Link zeigt den damaligen Inhalt schreibgeschützt; spätere Nachrichten werden nicht ergänzt. Gesperrte Gespräche erfordern vorherige Entsperrung."
      },
      {
        "title": "Kann ich meinen eigenen KI-Assistenten einrichten?",
        "body": "Wo verfügbar, melden Sie sich an, um einen KI-Assistenten mit eigenen Anweisungen, einem Modell und Wissensdateien zu erstellen und damit Unterhaltungen zu starten. Assistenten bleiben privat in Ihrem Konto und werden weder geteilt noch aufgelistet. Wie viele Sie erstellen können, hängt von Ihrem Konto ab."
      },
      {
        "title": "Kann ich Unterhaltungen aus einem anderen KI-Dienst übernehmen?",
        "body": "Wo verfügbar, melden Sie sich an, um frühere Unterhaltungen aus ChatGPT, Claude oder Gemini (Google Takeout) über deren offiziellen Datenexport oder aus einem als Markdown (.md) exportierten Perplexity-Thread zu importieren und eine Unterhaltung in Tomverse fortzusetzen. Wir berücksichtigen den Kontext Ihrer früheren Unterhaltungen sowie die Erinnerungen und den Antwortstil, die Sie bestätigt haben. Neue Antworten erzeugt das ausgewählte Tomverse-Modell, daher können sie vom ursprünglichen KI-Dienst abweichen."
      },
      {
        "title": "Kann ich Bilder erstellen?",
        "body": "Wo verfügbar, melden Sie sich an und beschreiben Sie das gewünschte Bild im Chat – oder einmal auf dem Bildschirm für Bilder – und vergleichen Sie die Ergebnisse mehrerer Bildmodelle nebeneinander. Ein angehängtes Foto können Sie ebenfalls per Beschreibung bearbeiten. Der Bildschirm für Bilder zeigt die Credits jedes Modells vor dem Erzeugen; antwortet der Chat mit einem Bild, werden die Bild-Credits ohne Bestätigung verbraucht."
      },
      {
        "title": "Kann ich Fragen zu meinen eigenen Dateien stellen?",
        "body": `Wo verfügbar, hängen Sie eine Datei an oder wählen Sie nach der Anmeldung eine aus Google Drive und stellen Sie Fragen zu ihrem Inhalt. Ohne Anmeldung können Sie pro Nachricht ${L.gf} Datei mit bis zu ${L.gMb} MB anhängen; angemeldet bis zu ${L.f} Dateien pro Nachricht, je ${L.mb} MB und insgesamt ${L.totalMb} MB. Die Grenzen hängen davon ab, ob Sie angemeldet sind, nicht vom Tarif. Sie können auch in einfachen Worten bitten, angehängte Fotos, PDFs und Tabellen umzuwandeln, zusammenzuführen oder aufzuteilen.`
      },
      {
        "title": "Worin unterscheiden sich Easy und Professional in Review?",
        "body": "Review hat zwei Modi. Easy ist für Menschen, die neu bei KI sind: Wählen Sie die Unternehmen, von denen Sie Antworten möchten, und Tomverse wählt, wo verfügbar, für jede Frage ein Modell aus. Professional ist für Menschen, die wissen, wofür sich jedes Modell eignet: Wählen Sie die Modelle selbst und entscheiden Sie auch über Deep Research und Bildmodelle."
      },
      {
        "title": "Kann ich Tomverse in Claude Code oder Codex nutzen?",
        "body": "Ja, ab dem Tarif Pro. Erstellen Sie in den Einstellungen unter API-Schlüssel einen Schlüssel (beginnt mit tvk_) und verbinden Sie ihn mit einem Coding-Tool wie Claude Code, Codex oder Cursor; die Modelle nutzen dann dieselben Credits. Claude Code und Codex verwenden nur die Modelle ihres eigenen Anbieters (Claude und OpenAI), OpenAI-kompatible Tools wie Cursor können Modelle aller Anbieter nutzen.",
        "link": { "label": "Zur Entwicklerseite", "href": "/developers" }
      },
      {
        "title": "Verbraucht eine eingeschaltete Websuche mehr Credits?",
        "body": "Jedes Modell, das tatsächlich eine Websuche ausführt, kostet 8 Credits zusätzlich, unabhängig von der Anzahl der Suchen. Modelle, die nicht gesucht haben, erhalten die 8 Credits zurück; bei Perplexity-Modellen fällt kein Aufpreis an."
      }
    ],
    "cta": {
      "label": "Erste Schritte",
      "href": "/support/help-centre"
    }
  },
  "es": {
    "eyebrow": "FAQ",
    "title": "Preguntas frecuentes",
    "description": "Resuelve tus dudas sobre Chat y Review, cómo empezar gratis, elegir modelos y usar créditos.",
    "sections": [
      {
        "title": "¿Cuándo uso Chat o Review?",
        "body": "Usa Chat para conversar con un modelo o recibir ayuda para elegirlo. Usa Review para comparar respuestas a la misma pregunta y examinar diferencias y condiciones omitidas."
      },
      {
        "title": "¿Qué puedo probar sin crear una cuenta?",
        "body": "Prueba Review sin cuenta. Chat como invitado está disponible donde se ofrece. Hay límites de modelos y uso; consulta los requisitos en pantalla para guardar, compartir y adjuntar archivos."
      },
      {
        "title": "¿Puedo elegir el modelo por mi cuenta?",
        "body": "También puedes seleccionar un modelo. Smart Adaptive considera la pregunta, las funciones necesarias, el coste y la calidad. Los modelos disponibles dependen de tu cuenta y plan."
      },
      {
        "title": "¿Cómo funciona la mejora de preguntas?",
        "body": "En Chat con Smart Adaptive activado, Tomverse reformula tu pregunta de forma más clara antes de enviarla al modelo que responde. La pantalla y el historial conservan tu mensaje tal como lo escribiste. No se reformulan todos los mensajes, y si eliges un modelo tú mismo no se reformula automáticamente. Si la pregunta se reformuló, la respuesta lleva la etiqueta «Automático» con un apartado plegado «Cómo leyó Auto tu mensaje» que muestra la frase en la que se basó la respuesta. Solo se ve en pantalla justo después de recibir la respuesta, no al reabrir la conversación."
      },
      {
        "title": "¿AI Review elige la respuesta correcta?",
        "body": "AI Review compara coincidencias, diferencias, conflictos y omisiones de las respuestas. No verifica los hechos de forma independiente ni garantiza una respuesta correcta. Usa los puntos señalados para revisar las fuentes."
      },
      {
        "title": "¿Usar más modelos consume más créditos?",
        "body": "Cada modelo seleccionado consume créditos. Tu pregunta, la conversación anterior y el contenido de los adjuntos cuentan juntos en la longitud de entrada: por encima de 16 000 tokens el uso se multiplica por 1,5, por encima de 50 000 por 2 y por encima de 100 000 por 3, y cada modelo que ejecuta una búsqueda web suma 8 créditos. Una ejecución de AI Review suele costar unos 8 créditos, que se devuelven si no se puede completar."
      },
      {
        "title": "¿Dónde se procesan los archivos adjuntos?",
        "body": "El proveedor elegido procesa el archivo o los extractos necesarios. El bloqueo y almacenamiento privado controlan el acceso, pero no eliminan el procesamiento del proveedor. Consulta seguridad y privacidad para retención y borrado. Los PDF escaneados cuyo texto no se puede leer se envían al servicio de OCR de Mistral AI para leerlo."
      },
      {
        "title": "Ya uso una IA gratuita. ¿Por qué probar Tomverse?",
        "body": "Tu herramienta puede bastar para preguntas sencillas. Tomverse resulta útil para cambiar modelos, comparar respuestas o reutilizar material y conversaciones. Pruébalo y elige según lo que necesites."
      },
      {
        "title": "¿Cuántos modelos puedo comparar en Review?",
        "body": "Lee hasta tres respuestas a la misma pregunta en paralelo. Elige los modelos disponibles para ti; se cuenta el uso de cada uno."
      },
      {
        "title": "¿Puedo guardar o compartir una conversación?",
        "body": "Inicia sesión para guardar y usar las funciones compatibles de compartir y descargar. El enlace muestra una instantánea de solo lectura; los mensajes posteriores no se añaden. Las conversaciones bloqueadas requieren verificación antes de compartir."
      },
      {
        "title": "¿Puedo crear mi propio asistente de IA?",
        "body": "Donde esté disponible, inicia sesión para crear un asistente de IA con tus propias instrucciones, un modelo y archivos de conocimiento, y empezar conversaciones con él. Los asistentes son privados de tu cuenta y no se comparten ni se publican en listas. Cuántos puedes crear depende de tu cuenta."
      },
      {
        "title": "¿Puedo traer conversaciones de otro servicio de IA?",
        "body": "Donde esté disponible, inicia sesión para importar conversaciones anteriores de ChatGPT, Claude o Gemini (Google Takeout) con su exportación oficial de datos, o de un hilo de Perplexity exportado en Markdown (.md), y continuar una conversación en Tomverse. Tenemos en cuenta el contexto de tus conversaciones anteriores y los recuerdos y el estilo de respuesta que has aprobado. Las nuevas respuestas las genera el modelo de Tomverse seleccionado, por lo que pueden diferir del servicio de IA original."
      },
      {
        "title": "¿Puedo crear imágenes?",
        "body": "Donde esté disponible, inicia sesión para describir en Chat la imagen que quieres, o describirla una sola vez en la pantalla de imágenes y comparar lado a lado los resultados de varios modelos de imagen. También puedes editar una foto adjunta describiendo el cambio. La pantalla de imágenes muestra los créditos de cada modelo antes de generar; cuando Chat responde con una imagen, los créditos de imagen se usan sin paso de confirmación."
      },
      {
        "title": "¿Puedo hacer preguntas sobre mis archivos?",
        "body": `Donde esté disponible, adjunta un archivo, o elige uno de Google Drive después de iniciar sesión, y haz preguntas sobre su contenido. Sin iniciar sesión puedes adjuntar ${L.gf} archivo de hasta ${L.gMb} MB por mensaje; con sesión iniciada, hasta ${L.f} archivos por mensaje, ${L.mb} MB cada uno y ${L.totalMb} MB en total. Los límites dependen de si has iniciado sesión, no del plan. También puedes pedir con palabras sencillas que se conviertan, unan o dividan las fotos, los PDF y las hojas de cálculo adjuntos.`
      },
      {
        "title": "¿Qué diferencia hay entre Easy y Professional en Review?",
        "body": "Review tiene dos modos. Easy es para quienes empiezan con la IA: elige las empresas de las que quieres respuestas y, donde esté disponible, Tomverse elige un modelo para cada pregunta. Professional es para quienes saben en qué es bueno cada modelo: elige tú mismo los modelos exactos y decide también sobre Deep Research y los modelos de imagen."
      },
      {
        "title": "¿Puedo usar Tomverse en Claude Code o Codex?",
        "body": "Sí, con el plan Pro o superior. Crea una clave (empieza por tvk_) en Claves de API de los ajustes y conéctala a una herramienta de programación como Claude Code, Codex o Cursor; los modelos usan los mismos créditos. Claude Code y Codex solo usan los modelos de su propio proveedor (Claude y OpenAI), mientras que las herramientas compatibles con OpenAI, como Cursor, pueden usar modelos de todos los proveedores.",
        "link": { "label": "Ver la página para desarrolladores", "href": "/developers" }
      },
      {
        "title": "¿Activar la búsqueda web consume más créditos?",
        "body": "Cada modelo que realmente ejecuta una búsqueda web suma 8 créditos, sin importar cuántas búsquedas haga. Los modelos que no buscaron recuperan esos 8 créditos, y los modelos de Perplexity no tienen cargo adicional."
      }
    ],
    "cta": {
      "label": "Primeros pasos",
      "href": "/support/help-centre"
    }
  },
  "pt": {
    "eyebrow": "FAQ",
    "title": "Perguntas frequentes",
    "description": "Tire dúvidas sobre Chat e Review, como começar grátis, escolher modelos e usar créditos.",
    "sections": [
      {
        "title": "Quando usar Chat ou Review?",
        "body": "Use Chat para conversar com um modelo ou receber ajuda na escolha. Use Review para comparar respostas à mesma pergunta e examinar diferenças e condições omitidas."
      },
      {
        "title": "O que posso experimentar sem criar uma conta?",
        "body": "Experimente o Review sem conta. O Chat como visitante está disponível onde é oferecido. Há limites de modelos e uso; veja na tela os requisitos para salvar, compartilhar e anexar arquivos."
      },
      {
        "title": "Posso escolher o modelo por conta própria?",
        "body": "Você também pode selecionar um modelo. O Smart Adaptive considera a pergunta, os recursos necessários, o custo e a qualidade. Os modelos disponíveis dependem da conta e do plano."
      },
      {
        "title": "Como funciona a melhoria de perguntas?",
        "body": "No Chat com o Smart Adaptive ativado, o Tomverse reformula sua pergunta de forma mais clara antes de enviá-la ao modelo que responde. A tela e o histórico mantêm sua mensagem exatamente como você a escreveu. Nem todas as mensagens são reformuladas, e escolher um modelo por conta própria desativa a reformulação automática. Se a pergunta foi reformulada, a resposta traz o rótulo «Automático» com um trecho recolhido «Como o Auto leu sua mensagem», que mostra a frase em que a resposta se baseou. Ele só aparece na tela logo após a resposta chegar, não ao reabrir a conversa."
      },
      {
        "title": "O AI Review escolhe a resposta correta?",
        "body": "O AI Review compara consensos, diferenças, conflitos e lacunas das respostas. Não verifica fatos de forma independente nem garante uma resposta correta. Use os pontos destacados para consultar as fontes."
      },
      {
        "title": "Usar mais modelos consome mais créditos?",
        "body": "Cada modelo selecionado consome créditos. Sua pergunta, a conversa anterior e o conteúdo dos anexos entram juntos no tamanho da entrada: acima de 16.000 tokens o uso é multiplicado por 1,5, acima de 50.000 por 2 e acima de 100.000 por 3, e cada modelo que executa uma busca na web soma 8 créditos. Uma execução do AI Review costuma custar cerca de 8 créditos, devolvidos se ela não puder ser concluída."
      },
      {
        "title": "Onde os anexos são processados?",
        "body": "O provedor escolhido processa o arquivo ou os trechos necessários. Bloqueio e armazenamento privado controlam o acesso, mas não eliminam o processamento do provedor. Veja segurança e privacidade para retenção e exclusão. PDFs escaneados cujo texto não pode ser lido são enviados ao serviço de OCR da Mistral AI para ler o texto."
      },
      {
        "title": "Já uso uma IA gratuita. Por que experimentar o Tomverse?",
        "body": "Sua ferramenta pode bastar para perguntas simples. O Tomverse ajuda a trocar modelos, comparar respostas ou reutilizar materiais e conversas. Experimente e escolha conforme suas necessidades."
      },
      {
        "title": "Quantos modelos posso comparar no Review?",
        "body": "Leia até três respostas à mesma pergunta lado a lado. Escolha os modelos disponíveis para você; o uso de cada um é contado."
      },
      {
        "title": "Posso salvar ou compartilhar uma conversa?",
        "body": "Entre na conta para salvar e usar os recursos compatíveis de compartilhamento e download. O link mostra uma cópia somente leitura daquele momento; novas mensagens não entram automaticamente. Conversas bloqueadas exigem verificação antes de compartilhar."
      },
      {
        "title": "Posso criar meu próprio assistente de IA?",
        "body": "Onde disponível, entre na sua conta para criar um assistente de IA com suas próprias instruções, um modelo e arquivos de conhecimento e começar conversas com ele. Os assistentes são privados da sua conta e não são compartilhados nem listados. Quantos você pode criar depende da sua conta."
      },
      {
        "title": "Posso trazer conversas de outro serviço de IA?",
        "body": "Onde disponível, entre na sua conta para importar conversas anteriores do ChatGPT, do Claude ou do Gemini (Google Takeout) usando a exportação oficial de dados, ou de um thread do Perplexity exportado em Markdown (.md), e continuar uma conversa no Tomverse. Consideramos o contexto das suas conversas anteriores e as memórias e o estilo de resposta que você aprovou. As novas respostas são geradas pelo modelo do Tomverse selecionado, por isso podem ser diferentes do serviço de IA original."
      },
      {
        "title": "Posso criar imagens?",
        "body": "Onde disponível, entre na sua conta para descrever no Chat a imagem que você quer, ou descrevê-la uma vez na tela de imagens e comparar lado a lado os resultados de vários modelos de imagem. Você também pode editar uma foto anexada descrevendo a mudança. A tela de imagens mostra os créditos de cada modelo antes de gerar; quando o Chat responde com uma imagem, os créditos de imagem são usados sem etapa de confirmação."
      },
      {
        "title": "Posso fazer perguntas sobre meus arquivos?",
        "body": `Onde disponível, anexe um arquivo, ou escolha um no Google Drive depois de entrar, e faça perguntas sobre o conteúdo. Sem entrar na conta, você pode anexar ${L.gf} arquivo de até ${L.gMb} MB por mensagem; com a conta, até ${L.f} arquivos por mensagem, ${L.mb} MB cada e ${L.totalMb} MB no total. Os limites dependem de você estar conectado, não do plano. Você também pode pedir em palavras simples para converter, juntar ou dividir fotos, PDFs e planilhas anexados.`
      },
      {
        "title": "Qual é a diferença entre Easy e Professional no Review?",
        "body": "O Review tem dois modos. Easy é para quem está começando com IA: escolha as empresas de quem você quer respostas e, onde disponível, o Tomverse escolhe um modelo para cada pergunta. Professional é para quem sabe em que cada modelo é bom: escolha você mesmo os modelos exatos e decida também sobre Deep Research e os modelos de imagem."
      },
      {
        "title": "Posso usar o Tomverse no Claude Code ou no Codex?",
        "body": "Sim, no plano Pro ou superior. Crie uma chave (começa com tvk_) em Chaves de API nas configurações e conecte-a a uma ferramenta de programação como Claude Code, Codex ou Cursor; os modelos usam os mesmos créditos. Claude Code e Codex usam apenas os modelos do próprio provedor (Claude e OpenAI), enquanto ferramentas compatíveis com OpenAI, como o Cursor, podem usar modelos de todos os provedores.",
        "link": { "label": "Ver a página para desenvolvedores", "href": "/developers" }
      },
      {
        "title": "Ativar a busca na web consome mais créditos?",
        "body": "Cada modelo que realmente executa uma busca na web soma 8 créditos, independentemente de quantas buscas faça. Os modelos que não pesquisaram recebem os 8 créditos de volta, e os modelos da Perplexity não têm cobrança extra."
      }
    ],
    "cta": {
      "label": "Primeiros passos",
      "href": "/support/help-centre"
    }
  }
},
  terms: {
    en: {
      eyebrow: "Legal",
      title: "Terms and Conditions",
      description: "These terms govern free and paid use of Tomverse, including accounts, AI providers, subscriptions, monthly and additional credits, cancellation, and disputes.",
      updated: "Last updated: November 16, 2026",
      sections: [
        {
          title: "Agreement, operator, and contact",
          body: "These terms are an agreement between you and Tomverse (\"we\", \"us\"), the operator of tomverse.app. Tomverse is the seller for subscriptions and credit packs you buy directly on tomverse.app. Stripe processes those payments. For in-app purchases through Google Play or the App Store, the seller may vary by storefront and purchase. Before confirming an in-app purchase, check the store's order details and the purchase terms for your country to identify the seller. Send billing questions and legal notices to support@tomverse.app or use the support form at tomverse.app/support.",
        },
        {
          title: "Accounts and use of the service",
          body: "You must provide accurate account information, protect access to your account, and take responsibility for account activity, prompts, uploaded files, and content you use or share. We may reasonably limit, suspend, or terminate access where necessary to address abuse, security risk, non-payment, legal requirements, or a material breach of these terms.",
        },
        {
          title: "Marketing email consent",
          body: "Your consent stays in effect until you withdraw it. There is no fixed expiry. You can withdraw it at any time in your email settings or with the unsubscribe link in any marketing message, without signing in. Withdrawing does not stop sign-in codes, billing receipts or service notices.",
        },
        {
          title: "Third-party AI providers and outputs",
          body: "Tomverse routes prompts and selected context to third-party AI providers and displays their responses. AI outputs can be inaccurate, incomplete, outdated, unsafe, or unsuitable and are not professional legal, medical, financial, safety, or other advice. Verify important outputs and obtain qualified advice before making high-impact decisions.",
        },
        {
          title: "Plans, AI credits, and fair use",
          body: "Free, Pro, and Max provide the features and monthly AI-credit allowances shown on the pricing and account pages. Credit use varies by model, reasoning mode, and input size. Monthly credits reset at the beginning of each calendar month in UTC, do not roll over, are not transferable, and have no cash value. Fair-use, abuse-prevention, model, provider-cost, file, and context limits continue to apply.",
        },
        {
          title: "Additional credit packs",
          body: "An additional credit pack is a one-time purchase that is separate from a subscription and its monthly credits. Additional credits bought on the web expire 365 days after purchase; credits bought through an app store do not expire. Additional credits are not transferable and cannot be redeemed for cash. Tomverse deducts available monthly plan credits first and then additional-credit lots in order of earliest expiry. A pack increases only the credit balance available for usage: it does not upgrade the plan or increase model access, features, daily limits, plan-specific higher-cost model limits, fair-use limits, or other safeguards.",
        },
        {
          title: "Monthly and annual subscriptions; automatic renewal",
          body: "Pro and Max are recurring subscriptions. Purchases on the web are processed by Stripe. Purchases in the Android or iOS app are processed by Google Play or the App Store, whose own screens and policies govern the price, cancellation and refunds of that purchase, and an app-store subscription is not cancelled by deleting your Tomverse account. Monthly subscriptions are charged in advance and renew each month. Annual subscriptions are charged in advance for the year and renew each year. Unless you cancel before the next renewal, you authorise Stripe, or the app store for an in-app purchase, to charge the payment method on file for the amount and currency shown at checkout. We will give reasonable notice of a material price change where required and you may cancel before it takes effect.",
        },
        {
          title: "Promotions and annual discounts",
          body: "A promotion applies only to the plan, billing interval, duration, redemption limit, and expiry disclosed for that code. Promotions do not combine with the annual-plan discount unless the specific promotion expressly permits stacking. When a limited promotion ends, the subscription renews at the then-disclosed regular price unless cancelled. A discount has no separate cash value.",
        },
        {
          title: "Cancellation and end of paid access",
          body: "You can schedule cancellation from the account billing controls. Cancellation stops the next automatic renewal; it does not normally end access immediately. Paid features remain available until the current monthly or annual period ends, after which the account moves to the available Free plan. There is no early-termination fee and cancellation alone does not create an automatic prorated refund. An approved refund or a termination for cause may end paid access earlier. Cancelling or downgrading a subscription does not by itself remove valid additional credits: they remain available until their stated expiry, but can be used only with the model access, features, daily limits, and safeguards of the account's then-current plan.",
        },
        {
          title: "Refunds and provider failures",
          body: "Subscription and additional-credit refund requests are governed by the Refund Policy at tomverse.app/refund and any rights that cannot be excluded by law. A failed or empty provider response normally releases reserved AI credits automatically; a user-cancelled response that already produced usable output may consume a proportionate amount. An approved full or partial additional-credit refund, or a chargeback, reverses the corresponding credit entitlement. Available credits are revoked first; any corresponding entitlement already used may be recorded as credit debt and offset against future monthly or additional-credit grants, and access may be temporarily limited while a payment dispute remains unresolved. If an incident appears to have consumed credits incorrectly, contact support with the trace ID so we can review the logs.",
        },
        {
          title: "Currency, taxes, and payment processing",
          body: "Local-currency estimates shown before checkout are informational. The amount, billing interval, currency, and any applicable tax shown by Stripe Checkout before confirmation control the transaction. Your bank, card issuer, wallet, or payment provider may apply its own exchange rate or fee. Tomverse does not store complete payment-card details.",
        },
        {
          title: "Acceptable use and rights in content",
          body: "Do not use Tomverse to violate law, infringe rights, abuse providers, bypass limits, upload malicious material, or process content you are not entitled to use. You retain rights you hold in your input. You grant Tomverse the limited rights necessary to process that input, operate requested features, and send relevant context to the AI providers you select.",
        },
        {
          title: "API keys and coding tools",
          body: "You can create API keys in Settings to connect coding tools and other apps to Tomverse. Keep a key secret like a password: requests sent with your key are treated as use of your account and are charged to the same monthly and additional credits. Each request is charged separately, including a follow-up request that returns a tool result. A failed or empty response is not charged; if the connection drops during a response, the output already generated may be charged. You can set a credit limit and expiry for a key and revoke it at any time. Do not sell or share a key, or offer it to others as a service. We may limit request rates to prevent abuse, and the terms of the AI provider that serves a request also apply.",
        },
        {
          title: "Consumer rights, governing law, and disputes",
          body: "Nothing in these terms excludes guarantees, remedies, or other rights that cannot lawfully be excluded, including rights that may apply under the Australian Consumer Law. To the extent permitted by law, these terms are governed by the laws of Queensland, Australia. Please contact support first so we can try to resolve a dispute; this does not restrict your right to contact a regulator, tribunal, or court with jurisdiction.",
        },
      ],
      cta: { label: "Contact support", href: "/support" },
    },
    ko: {
      eyebrow: "법적 고지",
      title: "이용약관",
      description: "계정, AI 제공자, 구독, 월 크레딧과 추가 크레딧, 취소 및 분쟁을 포함한 Tomverse의 무료·유료 서비스 이용 조건입니다.",
      updated: "최종 업데이트: 2026년 11월 16일",
      sections: [
        {
          title: "약관 동의, 운영 주체 및 연락처",
          body: "Tomverse는 tomverse.app에서 제공되는 서비스 및 운영 명칭입니다(이하 ‘당사’), Tomverse Review를 비롯한 Tomverse의 제품들을 운영합니다. 유료 거래의 법적 판매자 또는 계약 운영 주체는 해당 Stripe 결제 화면, 영수증 또는 인보이스에 표시된 사업자입니다. 결제·법률 관련 문의는 support@tomverse.app 또는 tomverse.app/support의 지원 폼으로 접수할 수 있습니다.",
        },
        {
          title: "계정 및 서비스 이용",
          body: "사용자는 정확한 계정 정보를 제공하고 계정 접근을 보호해야 하며, 계정 활동, 프롬프트, 업로드 파일, 사용하거나 공유하는 콘텐츠에 책임을 집니다. 남용, 보안 위험, 미결제, 법적 의무 또는 중대한 약관 위반에 대응하기 위해 합리적으로 필요한 범위에서 접근을 제한·정지·종료할 수 있습니다.",
        },
        {
          title: "광고성 이메일 수신동의",
          body: "수신동의는 철회하실 때까지 유효하며 별도의 만료 기간을 두지 않습니다. 이메일 설정 또는 광고성 메일에 포함된 수신거부 링크에서 로그인 없이 언제든 철회하실 수 있습니다. 철회하셔도 로그인 코드, 결제 영수증, 서비스 공지는 계속 발송됩니다.",
        },
        {
          title: "제3자 AI 제공자와 출력",
          body: "Tomverse는 프롬프트와 선택된 맥락을 제3자 AI 제공자에게 전송하고 그 응답을 표시합니다. AI 출력은 부정확·불완전·오래되었거나 상황에 부적합할 수 있으며 법률, 의료, 금융, 안전 등 전문적인 조언이 아닙니다. 중요한 결정 전에는 결과를 독립적으로 확인하고 자격 있는 전문가의 조언을 받아야 합니다.",
        },
        {
          title: "플랜, AI 크레딧 및 공정사용",
          body: "Free, Pro, Max에는 요금 및 계정 페이지에 표시된 기능과 월 AI 크레딧 한도가 적용됩니다. 크레딧 사용량은 모델, 추론 방식, 입력 크기에 따라 달라집니다. 월 크레딧은 매월 1일 00:00 UTC에 초기화되며 이월·양도할 수 없고 현금 가치가 없습니다. 공정사용, 남용 방지, 모델, 제공자 비용, 파일 및 맥락 한도는 계속 적용됩니다.",
        },
        {
          title: "추가 크레딧 팩",
          body: "추가 크레딧 팩은 구독 및 구독에 포함된 월 크레딧과 분리된 일회성 구매 상품입니다. 웹에서 구매한 추가 크레딧은 구매일로부터 365일 후 만료되며, 앱 스토어에서 구매한 추가 크레딧은 만료되지 않습니다. 추가 크레딧은 양도하거나 현금으로 교환할 수 없습니다. Tomverse는 사용 가능한 월 플랜 크레딧을 먼저 차감한 뒤 만료일이 빠른 추가 크레딧 묶음부터 차감합니다. 추가 크레딧은 사용 가능한 크레딧 잔액만 늘리며, 플랜을 업그레이드하거나 모델 접근권한, 기능, 일일 제한, 플랜별 고비용 모델 제한, 공정사용 한도 또는 기타 안전장치를 늘리지 않습니다.",
        },
        {
          title: "월간·연간 구독과 자동 갱신",
          body: "Pro와 Max는 정기 구독입니다. 웹에서 구매하면 Stripe가 결제를 처리하고, Android·iOS 앱에서 구매하면 Google Play 또는 App Store가 처리하며 그 구매의 가격·취소·환불은 해당 스토어의 화면과 정책을 따릅니다. 스토어 구독은 Tomverse 계정을 삭제해도 취소되지 않습니다. 월간 구독은 매월 선결제 후 매월 자동 갱신되고, 연간 구독은 1년분을 선결제한 후 매년 자동 갱신됩니다. 다음 갱신 전에 취소하지 않으면 결제 화면에 표시된 금액과 통화로 저장된 결제수단에 청구하는 데 동의한 것으로 봅니다. 중대한 가격 변경은 법이 요구하는 경우 합리적인 기간 전에 안내하며, 적용 전에 취소할 수 있습니다.",
        },
        {
          title: "프로모션과 연간 할인",
          body: "프로모션은 해당 코드에 표시된 플랜, 결제 주기, 적용 기간, 최대 사용 횟수 및 종료일에만 적용됩니다. 특정 프로모션에서 중복 적용을 명시적으로 허용하지 않는 한 연간 플랜 할인과 중복되지 않습니다. 기간 한정 프로모션이 끝나면 취소하지 않는 한 안내된 정가로 갱신됩니다. 할인 금액 자체에는 별도의 현금 가치가 없습니다.",
        },
        {
          title: "구독 취소와 유료 서비스 종료 시점",
          body: "계정의 결제 관리 영역에서 구독 취소를 예약할 수 있습니다. 취소는 다음 자동 갱신을 중단하며 일반적으로 유료 접근을 즉시 종료하지 않습니다. 현재 월간 또는 연간 결제 기간이 끝날 때까지 유료 기능을 사용할 수 있고, 이후 사용 가능한 Free 플랜으로 전환됩니다. 중도 해지 수수료는 없으며 단순 취소만으로 자동 일할 환불이 발생하지 않습니다. 환불 승인 또는 중대한 위반에 따른 종료 시에는 유료 접근이 더 일찍 끝날 수 있습니다. 구독을 취소하거나 하위 플랜으로 변경해도 유효한 추가 크레딧은 그 자체로 소멸하지 않고 표시된 만료일까지 유지되지만, 변경 후 현재 플랜의 모델 접근권한, 기능, 일일 제한 및 안전장치 안에서만 사용할 수 있습니다.",
        },
        {
          title: "환불과 제공자 장애",
          body: "구독 및 추가 크레딧 환불 요청에는 tomverse.app/refund의 환불 정책과 법률상 배제할 수 없는 권리가 적용됩니다. AI 제공자 요청이 실패하거나 빈 응답으로 끝나면 예약된 크레딧은 일반적으로 자동 복원됩니다. 사용자가 취소하기 전에 사용 가능한 출력이 이미 생성된 경우에는 실제 생성량에 비례한 크레딧이 차감될 수 있습니다. 추가 크레딧의 전액·부분 환불이 승인되거나 차지백이 발생하면 해당 비율의 크레딧 권리가 취소됩니다. 남은 크레딧을 먼저 회수하고 이미 사용되어 회수할 수 없는 부분은 크레딧 부채로 기록해 이후 월 크레딧 또는 추가 크레딧 지급분에서 우선 상계할 수 있으며, 결제 분쟁이 해결될 때까지 사용을 임시 제한할 수 있습니다. 장애로 크레딧이 잘못 차감된 것으로 보이면 추적 ID와 함께 지원팀에 문의해주세요.",
        },
        {
          title: "세금, 환율 및 결제 통화",
          body: "결제 전 표시되는 현지 통화 금액은 참고용 환산값입니다. 최종 확인 전 Stripe 결제 화면에 표시된 금액, 결제 주기, 통화 및 적용 세금이 실제 거래 기준입니다. 은행, 카드사, 지갑 또는 결제 제공자가 자체 환율이나 수수료를 적용할 수 있습니다. Tomverse는 전체 카드 정보를 직접 저장하지 않습니다.",
        },
        {
          title: "허용되는 사용과 콘텐츠 권리",
          body: "법 위반, 권리 침해, 제공자 남용, 한도 우회, 악성 콘텐츠 업로드 또는 권한 없는 데이터 처리를 위해 Tomverse를 사용해서는 안 됩니다. 사용자는 자신이 보유한 입력 콘텐츠의 권리를 유지하며, 요청한 기능 수행과 선택한 AI 제공자에게 필요한 맥락을 전송하는 데 필요한 제한적 처리 권한을 Tomverse에 부여합니다.",
        },
        {
          title: "API 키와 코딩 도구",
          body: "설정에서 API 키를 만들어 코딩 도구와 다른 앱을 Tomverse에 연결할 수 있습니다. 키는 비밀번호처럼 보관해야 합니다. 키로 보낸 요청은 계정 사용으로 보며 같은 월 크레딧과 추가 크레딧에서 차감합니다. 도구 실행 결과를 담아 다시 보내는 요청을 포함해 요청마다 따로 차감됩니다. 실패하거나 빈 응답은 차감하지 않으며, 응답 중 연결이 끊기면 이미 생성된 출력만큼 차감될 수 있습니다. 키마다 크레딧 한도와 만료일을 정할 수 있고 언제든 폐기할 수 있습니다. 키를 판매·공유하거나 다른 사람에게 서비스로 제공해서는 안 됩니다. 남용을 막기 위해 요청 속도를 제한할 수 있으며, 요청을 처리하는 AI 공급자의 이용 조건도 함께 적용됩니다.",
        },
        {
          title: "소비자 권리, 준거법 및 분쟁 처리",
          body: "본 약관은 호주 소비자법을 포함해 법률상 배제할 수 없는 보증, 구제수단 또는 권리를 제한하지 않습니다. 법이 허용하는 범위에서 본 약관에는 호주 퀸즐랜드주 법률이 적용됩니다. 분쟁이 발생하면 먼저 지원팀에 문의해 해결을 시도할 수 있으며, 이는 관할 규제기관, 재판소 또는 법원에 문제를 제기할 권리를 제한하지 않습니다.",
        },
      ],
      cta: { label: "지원팀에 문의", href: "/support" },
    },
    zh: {
      eyebrow: "法律",
      title: "条款与条件",
      description: "这些条款适用于 Tomverse 的免费和付费服务，包括账户、AI 提供商、订阅、月度积分、附加积分、取消和争议。",
      updated: "最后更新：2026 年 11 月 16 日",
      sections: [
        { title: "协议、运营方和联系方式", body: "Tomverse 是 tomverse.app 使用的服务和运营名称（‘我们’），旗下运营 Tomverse Review 等 Tomverse 产品。付费交易的法定销售方或合同运营方，是相应 Stripe 结账页、收据或发票上标明的实体。账单和法律通知可发送至 support@tomverse.app，或通过 tomverse.app/support 的支持表单提交。" },
        { title: "账户和服务使用", body: "你必须提供准确的账户信息、保护账户访问，并对账户活动、提示词、上传文件以及使用或分享的内容负责。为处理滥用、安全风险、未付款、法律要求或重大违约，我们可在合理必要范围内限制、暂停或终止访问。" },
        { title: "营销邮件同意", body: "您的同意在您撤回之前一直有效，没有固定的到期时间。您可以随时在邮件设置中，或通过任何营销邮件中的退订链接撤回同意，无需登录。撤回同意不会停止登录验证码、账单收据或服务通知的发送。" },
        { title: "第三方 AI 提供商和输出", body: "Tomverse 会把提示词和所选上下文发送给第三方 AI 提供商并显示其响应。AI 输出可能不准确、不完整、过时、不安全或不适合你的情况，也不构成法律、医疗、金融、安全或其他专业建议。在作出重大决定前，请核实重要输出并寻求合格专业人士的意见。" },
        { title: "方案、AI 积分和公平使用", body: "Free、Pro 和 Max 适用价格页及账户页显示的功能和月度积分额度。积分消耗因模型、推理方式和输入规模而异。月度积分在每个自然月开始时按 UTC 重置，不结转、不可转让且无现金价值。公平使用、防滥用、模型、提供商成本、文件和上下文限制仍然适用。" },
        { title: "附加积分包", body: "附加积分包是与订阅及其月度积分分开的单次购买。网页购买的附加积分自购买之日起 365 天后到期；通过应用商店购买的附加积分不会过期。附加积分不可转让，也不可兑换现金。Tomverse 先扣除可用的月度方案积分，再按最早到期顺序扣除附加积分。积分包只增加可用积分余额，不会升级方案，也不会增加模型访问、功能、每日限制、方案特定的高成本模型限制、公平使用限制或其他保障。" },
        { title: "月付、年付和自动续订", body: "Pro 和 Max 是定期订阅。网页购买由 Stripe 处理；在 Android 或 iOS 应用内购买由 Google Play 或 App Store 处理，该购买的价格、取消和退款以相应商店的页面和政策为准。删除 Tomverse 账户不会取消商店订阅。月付按月预付并每月续订；年付按年预付并每年续订。除非你在下次续订前取消，否则即授权 Stripe（应用内购买时为相应应用商店）按结账时显示的金额和币种向已保存的付款方式收费。如有重大价格变更，我们会在法律要求时提前合理通知，您可在生效前取消。" },
        { title: "促销和年付折扣", body: "促销仅适用于该代码披露的方案、计费周期、期限、兑换上限和到期日。除非特定促销明确允许，否则不与年付折扣叠加。限时促销结束后，订阅会按已披露的常规价格续订，除非取消。折扣本身没有现金价值。" },
        { title: "取消和付费访问结束", body: "你可以在账户的账单控制中安排取消。取消会停止下一次自动续订，通常不会立即终止访问。付费功能持续到当前月度或年度周期结束，之后账户转为可用的 Free 方案。没有提前解约费，单纯取消不会自动产生按比例退款。取消或降级订阅本身不会删除仍有效的附加积分；积分保留至标示的到期日，但只能在账户届时方案的模型访问、功能、每日限制和保障范围内使用。" },
        { title: "退款和提供商故障", body: "订阅和附加积分退款请求适用 tomverse.app/refund 的退款政策及法律不得排除的权利。提供商请求失败或返回空响应时，预留积分通常会自动释放；如果用户取消前已生成可用输出，可能按实际生成量扣除积分。附加积分的全部或部分退款获批，或发生拒付时，相应比例的积分权益会被撤销。系统先收回可用积分；已使用而无法收回的部分可记为积分债务，并从未来月度积分或附加积分发放中优先抵扣，付款争议未解决期间也可临时限制访问。若故障似乎错误消耗了积分，请附上 trace ID 联系支持。" },
        { title: "币种、税费和付款处理", body: "结账前显示的本地币种换算仅供参考。Stripe 最终确认页显示的金额、计费周期、币种和适用税费是交易依据。银行、发卡机构、钱包或付款服务商可能使用自己的汇率或收取费用。Tomverse 不直接存储完整银行卡信息。" },
        { title: "可接受使用与内容权利", body: "不得利用 Tomverse 违反法律、侵犯权利、滥用提供商、绕过限制、上传恶意内容，或处理您无权使用的内容。您保留对自己输入内容所拥有的权利，并授予 Tomverse 处理该输入、运行您请求的功能以及向您选择的 AI 提供商发送相关上下文所需的有限权利。" },
        { title: "API 密钥与编程工具", body: "您可以在设置中创建 API 密钥，把编程工具和其他应用连接到 Tomverse。请像保管密码一样保管密钥：使用您的密钥发送的请求视为您账户的使用，并从同一月度积分和附加积分中扣除。每个请求单独计费，包括返回工具结果的后续请求。失败或空的响应不扣积分；如果响应过程中连接中断，可能按已生成的输出扣除积分。您可以为密钥设置积分上限和到期时间，并可随时撤销。不得出售或共享密钥，也不得将其作为服务提供给他人。为防止滥用，我们可能限制请求频率，处理请求的 AI 提供商的条款也同样适用。" },
        { title: "消费者权利、适用法律和争议", body: "本条款不排除法律不得排除的保证、救济或其他权利，包括可能适用的澳大利亚消费者法权利。在法律允许的范围内，本条款受澳大利亚昆士兰州法律管辖。请先联系支持尝试解决争议；这不限制你联系有管辖权的监管机构、仲裁庭或法院。" },
      ],
      cta: { label: "联系支持", href: "/support" },
    },
  },
  refund: {
    en: {
      eyebrow: "Billing",
      title: "Refund Policy",
      description: "Refund, billing correction, cancellation, subscription-credit, additional-credit, promotion, and provider-incident rules for Tomverse purchases.",
      updated: "Last updated: July 15, 2026",
      sections: [
        {
          title: "Scope and non-excludable consumer rights",
          body: "This policy applies to Pro and Max subscriptions and to one-time additional credit packs purchased through Tomverse and processed by Stripe, including a Starter Credit Pack purchased by a Free-plan user. Purchases made in the Android or iOS app through Google Play or the App Store follow the app-store section below. It does not exclude remedies or guarantees that cannot be excluded by law. Where the Australian Consumer Law applies, you may be entitled to cancellation, a refund for an unused portion, correction, or compensation for a major service failure or another failure that is not remedied within a reasonable time.",
        },
        {
          title: "When a refund or billing correction may be available",
          body: "We will review requests involving duplicate, unauthorised, or incorrect charges; a paid plan or purchased credit pack that was not delivered; a material service failure; or another circumstance where a refund is required by law. We may also approve a discretionary full or partial refund after considering when the charge occurred, the billing interval or pack, how much paid entitlement was used, and the facts supplied.",
          bullets: ["Duplicate, unauthorised, or incorrect charge", "Paid access or purchased credits not delivered, or a material service failure", "A remedy required by applicable consumer law"],
        },
        {
          title: "When a refund is generally not available",
          body: "Except where required by law, refunds are generally not provided for a change of mind, forgetting to cancel before renewal, dissatisfaction with the style or content of a valid AI response, unused time after a normal cancellation, unused monthly credits, or merely leaving purchased additional credits unused after they were correctly issued. Submitting a request does not guarantee approval and does not itself cancel a subscription or credit-pack entitlement.",
        },
        {
          title: "Monthly and annual cancellation",
          body: "Cancellation from the account area stops the next renewal. A monthly subscription normally remains active through the current paid month; an annual subscription normally remains active through the current paid year. Cancellation alone does not produce an automatic prorated refund. If a subscription refund is approved, that subscription is cancelled immediately and the account moves to Free.",
        },
        {
          title: "Monthly credits and additional credits",
          body: "AI credits are a service allowance, not stored money. Monthly plan credits reset each calendar month in UTC, do not roll over, and remain tied to the applicable plan period. Additional credits are a separate one-time purchase and do not reset with the monthly allowance. Credits bought on the web expire 365 days after purchase; credits bought through an app store do not expire. Both balances are non-transferable and cannot be redeemed for cash. Tomverse deducts available monthly plan credits first and then additional-credit lots in order of earliest expiry.",
        },
        {
          title: "Plan cancellation and additional-credit access",
          body: "Cancelling or downgrading Pro or Max does not by itself remove valid additional credits. They remain on the account until their stated expiry, including after the account moves to Free. Additional credits increase usage capacity only: they do not unlock a higher plan, models, files or other features, and they do not increase daily limits, plan-specific higher-cost model limits, fair-use limits, or other safeguards. They can be used only within the permissions and limits of the account's current plan.",
        },
        {
          title: "Additional-credit refunds, partial refunds, and chargebacks",
          body: "If a full or partial refund is approved, Tomverse reverses the corresponding proportion of the purchased additional-credit entitlement. Available additional credits from the purchase are revoked first. If some of that entitlement has already been used and cannot be recovered, the unrecovered credits and associated funded usage allowance may be recorded as credit debt and offset before future monthly credits or additional-credit purchases are made available. A chargeback or payment dispute may trigger the same provisional reversal and a temporary restriction on AI use while the dispute is unresolved. If the dispute is resolved in the purchaser's favour, the related provisional revocation and debt are restored or cleared to the extent recorded by the system. These rules do not limit rights or remedies that cannot be excluded by law.",
        },
        {
          title: "Promotional purchases",
          body: "Any approved refund is limited to the amount actually paid after the promotion; the undiscounted price and the discount itself are not refundable. A zero-dollar promotion has no cash refund value. Unless required by law or caused by a Tomverse billing error, a used or refunded promotion code is not guaranteed to be reissued. Promotion and annual-plan discounts stack only when the specific promotion expressly allows it.",
        },
        {
          title: "Provider incidents and credit restoration",
          body: "When an AI provider request fails before a usable answer or returns empty, Tomverse normally releases the reserved credits automatically. If you cancel after usable output has begun, a proportionate credit charge may remain. Provider downtime does not automatically create a cash refund, but a material unresolved service failure may qualify for a remedy under this policy or applicable law. Send the trace ID to support if credits appear incorrect.",
        },
        {
          title: "Taxes, exchange rates, and payment currency",
          body: "Refunds cannot exceed the amount and currency actually captured by Stripe. Local price estimates may differ from the final amount because Stripe, your bank, card issuer, wallet, or payment provider may apply taxes, exchange rates, or fees. The Stripe receipt or invoice is the record of the captured amount and merchant identity. Third-party exchange or payment fees are governed by that provider.",
        },
        {
          title: "App-store purchases",
          body: "Subscriptions and credit packs bought in the Android or iOS app are processed by Google Play or the App Store, so refunds for them are requested from that store under its policy, and cancellation is managed in that store's subscription settings. Deleting your Tomverse account does not cancel an app-store subscription. If the store refunds a purchase, Tomverse revokes the unused credits from it and may record credits already used as credit debt, offset against later credit grants. These rules do not limit rights that cannot be excluded by law.",
        },
        {
          title: "How to request and how we process it",
          body: "Pro and Max subscribers can submit a refund review from the account billing area. Anyone who bought a subscription or credit pack, including a Starter Credit Pack on the Free plan, can also email support@tomverse.app. Include the account email, plan, pack if applicable, charge date, transaction or receipt reference, reason, and any trace ID. Requests are reviewed individually. If approved, Tomverse submits the eligible refund to Stripe. A subscription refund may cancel or downgrade the related paid plan; a credit-pack refund reverses only the corresponding pack entitlement and does not by itself cancel a subscription. The time for funds to appear depends on Stripe and the payment provider.",
        },
        {
          title: "Operator and disputes",
          body: "Tomverse operates tomverse.app, and the legal seller for a transaction is identified on its Stripe receipt or invoice. Questions or disputes can be sent to support@tomverse.app or tomverse.app/support. You may also use any regulator, tribunal, or court process available under applicable law.",
        },
      ],
      cta: { label: "Contact billing support", href: "/support" },
    },
    ko: {
      eyebrow: "결제",
      title: "환불 정책",
      description: "Tomverse 구독 및 추가 크레딧 구매의 환불, 오청구 정정, 취소, 크레딧, 프로모션 및 제공자 장애 처리 기준입니다.",
      updated: "최종 업데이트: 2026년 7월 15일",
      sections: [
        {
          title: "적용 범위와 배제할 수 없는 소비자 권리",
          body: "본 정책은 Tomverse에서 구매하고 Stripe가 처리한 Pro·Max 구독과 일회성 추가 크레딧 팩에 적용되며, Free 플랜 사용자가 구매한 Starter Credit Pack도 포함합니다. Android·iOS 앱에서 Google Play 또는 App Store로 구매한 경우에는 아래 ‘앱 스토어 구매’ 항목을 따릅니다. 본 정책은 법률상 배제할 수 없는 보증이나 구제수단을 제한하지 않습니다. 호주 소비자법이 적용되는 경우 중대한 서비스 실패 또는 합리적인 기간 안에 해결되지 않은 문제에 대해 계약 취소, 미사용 부분 환불, 문제 시정 또는 손해 배상을 받을 권리가 있을 수 있습니다.",
        },
        {
          title: "환불 또는 결제 정정이 가능한 경우",
          body: "중복·무단·오청구, 결제한 플랜 또는 구매한 크레딧 팩이 지급되지 않은 경우, 중대한 서비스 실패 또는 법률상 환불이 필요한 사유는 검토 후 정정하거나 환불합니다. 그 밖의 요청도 결제 시점, 월간·연간 결제 주기 또는 팩, 사용한 유료 권리의 양 및 제출된 사실관계를 고려해 전액 또는 부분 환불을 재량으로 승인할 수 있습니다.",
          bullets: ["중복, 무단 또는 잘못된 금액의 청구", "유료 접근 또는 구매 크레딧 미지급, 혹은 중대한 서비스 실패", "적용되는 소비자법이 요구하는 구제"],
        },
        {
          title: "일반적으로 환불되지 않는 경우",
          body: "법률상 환불이 필요한 경우를 제외하고, 단순 변심, 갱신 전 취소를 잊은 경우, 정상 생성된 AI 답변의 문체·내용에 대한 불만, 일반 취소 후 남은 기간, 사용하지 않은 월 크레딧 또는 정상 지급된 추가 크레딧을 단순히 사용하지 않은 경우는 원칙적으로 환불 대상이 아닙니다. 환불 요청 제출은 승인을 보장하지 않으며 그 자체로 구독이나 크레딧 팩 권리를 취소하지 않습니다.",
        },
        {
          title: "월간·연간 구독 취소",
          body: "계정 영역에서 취소하면 다음 갱신이 중단됩니다. 월간 구독은 일반적으로 현재 결제 월 말까지, 연간 구독은 현재 결제 연도 말까지 유지됩니다. 단순 취소로 자동 일할 환불이 발생하지 않습니다. 구독 환불이 승인되면 그 구독은 즉시 해지되고 계정은 Free로 바뀝니다.",
        },
        {
          title: "월 크레딧과 추가 크레딧",
          body: "AI 크레딧은 예치금이 아닌 서비스 사용 한도입니다. 월 플랜 크레딧은 매월 1일 00:00 UTC에 초기화되고 이월되지 않으며 해당 플랜 기간에 귀속됩니다. 추가 크레딧은 월 크레딧과 분리된 일회성 구매분으로 월 초기화 때 사라지지 않습니다. 웹에서 구매한 추가 크레딧은 구매일로부터 365일 후 만료되고, 앱 스토어에서 구매한 추가 크레딧은 만료되지 않습니다. 두 잔액 모두 양도하거나 현금으로 교환할 수 없습니다. Tomverse는 사용 가능한 월 플랜 크레딧을 먼저 차감한 뒤 만료일이 빠른 추가 크레딧 묶음부터 차감합니다.",
        },
        {
          title: "플랜 해지 후 추가 크레딧 이용",
          body: "Pro 또는 Max를 취소하거나 하위 플랜으로 변경해도 유효한 추가 크레딧은 그 자체로 소멸하지 않으며, 계정이 Free로 전환된 뒤에도 표시된 만료일까지 유지됩니다. 추가 크레딧은 사용량만 늘리고 상위 플랜, 모델, 파일 등 기능을 해제하지 않으며, 일일 제한, 플랜별 고비용 모델 제한, 공정사용 한도 또는 기타 안전장치를 늘리지 않습니다. 항상 계정의 현재 플랜 권한과 제한 안에서만 사용할 수 있습니다.",
        },
        {
          title: "추가 크레딧의 전액·부분 환불 및 차지백",
          body: "추가 크레딧의 전액 또는 부분 환불이 승인되면 해당 구매에서 환불 비율에 해당하는 크레딧 권리를 취소합니다. 먼저 그 구매에서 남아 있는 추가 크레딧을 회수합니다. 이미 사용해 회수할 수 없는 권리와 관련 원가 한도는 크레딧 부채로 기록하고, 이후 월 크레딧 또는 추가 크레딧 구매분을 제공하기 전에 우선 상계할 수 있습니다. 차지백 또는 결제 분쟁에도 같은 임시 회수와 상계가 적용될 수 있고, 분쟁이 해결될 때까지 AI 사용을 임시 제한할 수 있습니다. 구매자에게 유리하게 분쟁이 종결되면 시스템에 기록된 범위에서 관련 임시 회수분과 부채를 복원하거나 해제합니다. 이 기준은 법률상 배제할 수 없는 권리나 구제수단을 제한하지 않습니다.",
        },
        {
          title: "프로모션 결제",
          body: "승인된 환불은 프로모션 적용 후 실제 결제한 금액을 초과할 수 없으며 정가와의 차액이나 할인 자체는 환불되지 않습니다. 100% 할인 결제에는 현금 환불 가치가 없습니다. 법률상 필요하거나 Tomverse 결제 오류가 원인인 경우를 제외하면 사용했거나 환불된 프로모션 코드의 재발급은 보장되지 않습니다. 연간 할인과 프로모션은 해당 코드가 명시적으로 허용한 경우에만 중복됩니다.",
        },
        {
          title: "AI 제공자 장애와 크레딧 복원",
          body: "AI 제공자 요청이 사용 가능한 답변을 만들기 전에 실패하거나 빈 응답을 반환하면 Tomverse는 일반적으로 예약 크레딧을 자동 복원합니다. 사용 가능한 출력이 시작된 후 사용자가 취소하면 생성량에 비례한 크레딧이 남을 수 있습니다. 제공자 장애가 곧바로 현금 환불을 발생시키지는 않지만, 해결되지 않은 중대한 서비스 실패는 본 정책 또는 적용 법률에 따른 구제 대상이 될 수 있습니다. 크레딧이 잘못 차감된 것으로 보이면 추적 ID를 보내주세요.",
        },
        {
          title: "세금, 환율 및 결제 통화",
          body: "환불액은 Stripe가 실제 승인한 금액과 통화를 초과할 수 없습니다. 현지 가격 환산값은 Stripe, 은행, 카드사, 지갑 또는 결제 제공자가 적용하는 세금, 환율이나 수수료로 인해 최종 금액과 다를 수 있습니다. 실제 결제 금액과 판매자 정보는 Stripe 영수증 또는 인보이스를 기준으로 합니다. 제3자의 환전·결제 수수료에는 해당 제공자 정책이 적용됩니다.",
        },
        {
          title: "앱 스토어 구매",
          body: "Android·iOS 앱에서 구매한 구독과 크레딧 팩은 Google Play 또는 App Store가 결제를 처리하므로, 환불은 해당 스토어의 정책에 따라 그 스토어에 요청하고 해지는 그 스토어의 구독 설정에서 관리합니다. Tomverse 계정을 삭제해도 스토어 구독은 해지되지 않습니다. 스토어가 구매를 환불하면 Tomverse는 그 구매에서 남은 크레딧을 회수하고, 이미 사용한 크레딧은 크레딧 부채로 기록해 이후 지급되는 크레딧에서 상계할 수 있습니다. 이 기준은 법률상 배제할 수 없는 권리를 제한하지 않습니다.",
        },
        {
          title: "환불 요청 및 처리 절차",
          body: "Pro·Max 구독자는 계정 결제 영역에서 환불 심사를 요청할 수 있습니다. Free 플랜에서 산 Starter Credit Pack을 포함해 구독이나 크레딧 팩을 구매한 분은 누구나 support@tomverse.app으로도 요청할 수 있습니다. 계정 이메일, 플랜, 해당하는 경우 팩 이름, 결제일, 거래 또는 영수증 번호, 사유 및 관련 추적 ID를 포함해주세요. 요청은 개별 심사됩니다. 승인되면 Tomverse가 Stripe에 환불을 제출합니다. 구독 환불은 관련 유료 플랜을 취소하거나 하향 전환할 수 있고, 크레딧 팩 환불은 해당 팩 권리만 취소하며 그 자체로 구독을 취소하지 않습니다. 실제 입금 시점은 Stripe와 결제 제공자 처리 기간에 따라 달라집니다.",
        },
        {
          title: "운영 주체와 분쟁",
          body: "Tomverse는 tomverse.app을 운영하며 각 거래의 법적 판매자는 Stripe 영수증 또는 인보이스에 표시됩니다. 문의나 분쟁은 support@tomverse.app 또는 tomverse.app/support로 접수할 수 있고, 적용 법률에 따라 이용 가능한 규제기관, 재판소 또는 법원 절차를 이용할 수 있습니다.",
        },
      ],
      cta: { label: "결제 지원 문의", href: "/support" },
    },
    zh: {
      eyebrow: "账单",
      title: "退款政策",
      description: "适用于 Tomverse 订阅和附加积分购买的退款、账单更正、取消、积分、促销和提供商故障规则。",
      updated: "最后更新：2026 年 7 月 15 日",
      sections: [
        { title: "范围和不可排除的消费者权利", body: "本政策适用于通过 Tomverse 购买并由 Stripe 处理的 Pro、Max 订阅和一次性附加积分包，包括 Free 方案用户购买的 Starter Credit Pack。在 Android 或 iOS 应用中通过 Google Play 或 App Store 购买的，适用下文“应用商店购买”一节。本政策不排除法律不得排除的保证或救济。在澳大利亚消费者法适用时，重大服务故障或未在合理时间内纠正的问题可能使你有权取消、获得未使用部分退款、纠正或赔偿。" },
        { title: "可能退款或更正账单的情况", body: "我们会审查重复、未授权或错误收费；付费方案或购买的积分包未交付；重大服务故障；或法律要求退款的情况。其他请求可根据收费时间、计费周期或积分包、已使用的付费权益及提交的事实，酌情批准全部或部分退款。", bullets: ["重复、未授权或错误收费", "未提供付费访问或购买的积分，或发生重大服务故障", "适用消费者法要求的救济"] },
        { title: "通常不退款的情况", body: "除非法律要求，改变主意、忘记在续订前取消、对有效 AI 回答的风格或内容不满意、正常取消后的未使用时间、未使用月度积分，或正确发放后仅未使用的附加积分，通常不予退款。提交请求不保证批准，也不会自动取消订阅或积分包权益。" },
        { title: "月付和年付取消", body: "账户区域取消会停止下一次续订。月付通常持续到当前付费月结束，年付持续到当前付费年结束。取消本身不会自动按比例退款。订阅退款获批后，该订阅会立即取消，账户转为 Free。" },
        { title: "月度积分和附加积分", body: "AI 积分是服务额度，不是储值资金。月度方案积分按 UTC 在每个自然月开始时重置，不结转，并归属于相应方案周期。附加积分是独立的一次性购买，不会随月度额度重置。网页购买的附加积分自购买之日起 365 天后到期；通过应用商店购买的附加积分不会过期。两种余额均不可转让或兑换现金。Tomverse 先扣除可用月度方案积分，再按最早到期顺序扣除附加积分。" },
        { title: "取消方案后的附加积分", body: "取消或降级 Pro、Max 本身不会删除仍有效的附加积分。即使账户转为 Free，积分仍保留至标示的到期日。附加积分只增加用量，不会解锁更高方案、模型、文件或其他功能，也不会提高每日限制、方案特定的高成本模型限制、公平使用限制或其他保障；只能在账户当前方案的权限和限制内使用。" },
        { title: "附加积分的全额退款、部分退款和拒付", body: "附加积分的全部或部分退款获批时，Tomverse 会按相应比例撤销购买权益，并先收回该购买中尚未使用的积分。已经使用而无法收回的积分及相关资助用量可记为积分债务，并在未来月度积分或附加积分购买可用前优先抵扣。拒付或付款争议可触发相同的临时撤销，并在争议未解决期间临时限制 AI 使用。若争议最终对购买者有利，系统会在记录范围内恢复或清除相关临时撤销和债务。本规则不限制法律不得排除的权利或救济。" },
        { title: "促销购买", body: "获批退款不超过促销后实际支付的金额；原价差额和折扣本身不退款。零元促销没有现金退款价值。除法律要求或 Tomverse 账单错误外，不保证重新发放已使用或已退款的促销代码。" },
        { title: "提供商故障和积分恢复", body: "AI 提供商在生成可用回答前失败或返回空响应时，Tomverse 通常会自动释放预留积分。可用输出开始后由用户取消时，可能保留按生成量计算的积分消耗。若积分似乎错误扣除，请附 trace ID 联系支持。" },
        { title: "税费、汇率和付款币种", body: "退款不超过 Stripe 实际收取的金额和币种。本地价格换算可能因税费、汇率或第三方费用与最终金额不同。实际金额和销售方身份以 Stripe 收据或发票为准。" },
        { title: "应用商店购买", body: "在 Android 或 iOS 应用中购买的订阅和积分包由 Google Play 或 App Store 处理付款，因此退款需按该商店的政策向该商店申请，取消则在该商店的订阅设置中管理。删除 Tomverse 账户不会取消商店订阅。如果商店退款，Tomverse 会收回该购买中未使用的积分，并可将已使用的积分记为积分债务，从之后发放的积分中抵扣。本规则不限制法律不得排除的权利。" },
        { title: "如何申请和处理", body: "Pro 和 Max 订阅者可从账户账单区域申请退款审查。购买了订阅或积分包的任何人（包括在 Free 方案中购买 Starter Credit Pack 的用户）也可以发送邮件至 support@tomverse.app 申请。请提供账户邮箱、方案、适用时的积分包名称、收费日期、交易或收据编号、原因和相关 trace ID。批准后，Tomverse 会向 Stripe 提交退款。订阅退款可能取消或降级相关付费方案；积分包退款只撤销对应积分包权益，不会因此自动取消订阅。到账时间取决于 Stripe 和付款服务商。" },
        { title: "运营方和争议", body: "Tomverse 运营 tomverse.app，每笔交易的法定销售方标示在 Stripe 收据或发票上。问题或争议可发送至 support@tomverse.app 或 tomverse.app/support，也可使用适用法律提供的监管机构、仲裁庭或法院程序。" },
      ],
      cta: { label: "联系账单支持", href: "/support" },
    },
  },
  safety: {
  "ko": {
    "eyebrow": "안전과 데이터 처리",
    "title": "안전과 데이터 처리",
    "description": "대화 접근, 공유 범위와 AI 제공자의 처리를 이해하고, 필요한 보호 기능을 선택하세요. 중요한 답변은 원문과 출처를 함께 확인하는 것이 좋습니다.",
    "sections": [
      {
        "title": "사용 중 나를 보호하는 기능",
        "body": "모델 이용 범위와 사용량, 파일 형식·용량 검사를 통해 사용할 수 있는 기능과 제한을 안내합니다. 지원되지 않는 파일은 이유를 확인하고 읽을 수 있는 형식으로 다시 준비할 수 있습니다."
      },
      {
        "title": "보안과 데이터 처리",
        "body": "답변을 만드는 AI 공급자는 그 답변에 필요한 질문과 자료를 처리합니다. Auto를 쓰면 Tomverse가 공급자를 고르고, 대화 제목 만들기 같은 일부 보조 단계는 Tomverse가 정한 공급자가 처리합니다. 대화를 잠그면 비밀번호를 입력해야 열고 공유·다운로드할 수 있으며, 잠금은 대화를 암호화하지 않고, 이미 만든 공유 링크도 닫지 않습니다. 공유 링크는 만든 시점의 대화 텍스트를 보여 주고, 공유된 페이지에 표시된 만료일에 자동으로 만료되며, 공유를 끄면 삭제됩니다. 공급자와 국가, 보관과 삭제는 개인정보 처리방침에서 확인하세요.",
        "link": { "label": "개인정보 처리방침 보기", "href": "/privacy" }
      },
      {
        "title": "AI의 한계와 서비스 상태",
        "body": "답변은 선택한 외부 AI 모델이 생성하며 틀리거나 빠진 내용이 있을 수 있습니다. AI Review는 답변끼리 비교하는 기능입니다. 추가 사실 확인과 웹 검색은 별도 작업이며, 현재 모델 제공 상태는 서비스 상태 페이지에서 확인할 수 있습니다.",
        "bodyLinks": [{ "text": "서비스 상태 페이지", "href": "/status?lang=ko" }]
      }
    ]
  },
  "en": {
    "eyebrow": "Safety and data handling",
    "title": "Safety and data handling",
    "description": "Understand access to conversations, sharing and AI-provider processing, then choose the controls you need. Check important answers against the original material and sources.",
    "sections": [
      {
        "title": "Controls that help protect your use",
        "body": "Model access, usage limits and file checks show what is supported. If a file is not supported, check the reason and prepare a readable version."
      },
      {
        "title": "Security and data handling",
        "body": "Who processes your conversation, what a lock does and how share links work. Read the privacy policy for providers, countries, retention and deletion.",
        "bullets": [
          "AI providers: The provider that writes an answer processes the question and material needed for it. With Auto, Tomverse chooses that provider, and some helper steps such as conversation titles use a provider Tomverse chooses.",
          "Conversation lock: Its password is needed to open, share or download a locked conversation. Locking does not encrypt it or close a share link that already exists.",
          "Share links: A share link shows the conversation's text as it was when you created it, expires automatically on the expiry date shown on the shared page and is deleted when you turn sharing off."
        ],
        "link": { "label": "Read the privacy policy", "href": "/privacy" }
      },
      {
        "title": "AI limitations and service status",
        "body": "Answers come from the selected external AI models and can be wrong or incomplete. AI Review compares those answers. External checks and web search are separate actions; see the service-status page for current availability.",
        "bodyLinks": [{ "text": "service-status page", "href": "/status?lang=en" }]
      }
    ]
  },
  "zh": {
    "eyebrow": "安全与数据处理",
    "title": "安全与数据处理",
    "description": "了解对话访问、分享范围与 AI 提供商处理，再选择所需保护功能。重要回答应结合原始资料与来源确认。",
    "sections": [
      {
        "title": "帮助保护使用过程的功能",
        "body": "模型范围、用量限制及文件检查会说明支持条件。文件不支持时，可查看原因并准备可读取版本。"
      },
      {
        "title": "安全与数据处理",
        "body": "生成回答的 AI 提供商会处理该回答所需的问题和资料。使用 Auto 时由 Tomverse 选择提供商，生成对话标题等部分辅助步骤由 Tomverse 选定的提供商处理。锁定对话后，需要输入密码才能打开、分享或下载；锁定不会加密对话，也不会关闭已存在的分享链接。分享链接显示创建时的对话文字，会自动过期，关闭分享后即删除。提供商、所在国家、保留和删除详情请查看隐私政策。",
        "link": { "label": "查看隐私政策", "href": "/privacy" }
      },
      {
        "title": "AI 局限与服务状态",
        "body": "回答由所选外部 AI 模型生成，可能错误或遗漏。AI Review 比较这些回答，外部核实与网页搜索是独立操作。当前可用状态请查看服务状态页。",
        "bodyLinks": [{ "text": "服务状态页", "href": "/status?lang=zh" }]
      }
    ]
  },
  "zh-Hant": {
    "eyebrow": "安全與資料處理",
    "title": "安全與資料處理",
    "description": "了解對話存取、分享範圍與 AI 供應商的處理方式，再選擇所需的保護功能。重要回答應結合原始資料與來源查證。",
    "sections": [
      {
        "title": "協助保護使用過程的功能",
        "body": "模型範圍、用量限制與檔案檢查會說明支援條件。檔案不支援時，可以查看原因並準備可讀取的版本。"
      },
      {
        "title": "安全與資料處理",
        "body": "生成回答的 AI 供應商會處理該回答所需的問題和資料。使用 Auto 時由 Tomverse 選擇供應商，產生對話標題等部分輔助步驟由 Tomverse 選定的供應商處理。鎖定對話後，需要輸入密碼才能開啟、分享或下載；鎖定不會加密對話，也不會關閉已存在的分享連結。分享連結顯示建立時的對話文字，會自動過期，關閉分享後即刪除。供應商、所在國家、保留與刪除詳情請查看隱私權政策。",
        "link": { "label": "查看隱私權政策", "href": "/privacy" }
      },
      {
        "title": "AI 限制與服務狀態",
        "body": "回答由所選的外部 AI 模型生成，可能有誤或遺漏。AI Review 會比較這些回答，外部查證與網頁搜尋則是獨立的操作。目前的可用狀態請查看服務狀態頁。",
        "bodyLinks": [{ "text": "服務狀態頁", "href": "/status?lang=zh-Hant" }]
      }
    ]
  },
  "fr": {
    "eyebrow": "Sécurité et traitement des données",
    "title": "Sécurité et traitement des données",
    "description": "Comprenez l’accès aux conversations, le partage et le traitement par les fournisseurs IA pour choisir les contrôles utiles. Vérifiez les réponses importantes dans les documents et sources.",
    "sections": [
      {
        "title": "Les contrôles qui protègent votre usage",
        "body": "L’accès aux modèles, les limites d’usage et les contrôles de fichiers précisent ce qui est pris en charge. En cas de refus, consultez le motif et préparez un fichier lisible."
      },
      {
        "title": "Sécurité et traitement des données",
        "body": "Le fournisseur d’IA qui rédige une réponse traite la question et les documents nécessaires. Avec Auto, Tomverse choisit ce fournisseur, et certaines étapes d’assistance, comme les titres de conversation, utilisent un fournisseur choisi par Tomverse. Une conversation verrouillée ne s’ouvre, ne se partage et ne se télécharge qu’avec son mot de passe ; le verrou ne la chiffre pas et ne ferme pas un lien de partage déjà créé. Un lien de partage montre le texte tel qu’il était à sa création, expire automatiquement à la date d’expiration affichée sur la page partagée et est supprimé quand vous désactivez le partage. Consultez la politique de confidentialité pour les fournisseurs, les pays, la conservation et la suppression.",
        "link": { "label": "Lire la politique de confidentialité", "href": "/privacy" }
      },
      {
        "title": "Limites de l’IA et état du service",
        "body": "Les modèles externes choisis génèrent les réponses, qui peuvent être erronées ou incomplètes. AI Review compare ces réponses. Vérifications externes et recherche web sont distinctes ; consultez l’état du service.",
        "bodyLinks": [{ "text": "l’état du service", "href": "/status?lang=fr" }]
      }
    ]
  },
  "de": {
    "eyebrow": "Sicherheit und Datenverarbeitung",
    "title": "Sicherheit und Datenverarbeitung",
    "description": "Verstehen Sie Gesprächszugriff, Freigaben und KI-Anbieter-Verarbeitung und wählen Sie nötige Schutzfunktionen. Prüfen Sie wichtige Antworten am Original und an Quellen.",
    "sections": [
      {
        "title": "Schutzfunktionen bei der Nutzung",
        "body": "Modellzugriff, Nutzungslimits und Dateiprüfungen zeigen die unterstützten Möglichkeiten. Prüfen Sie bei abgelehnten Dateien den Grund und erstellen Sie eine lesbare Fassung."
      },
      {
        "title": "Sicherheit und Datenverarbeitung",
        "body": "Der KI-Anbieter, der eine Antwort schreibt, verarbeitet die dafür nötige Frage und das Material. Mit Auto wählt Tomverse diesen Anbieter, und einige Hilfsschritte wie Unterhaltungstitel nutzen einen von Tomverse gewählten Anbieter. Eine gesperrte Unterhaltung lässt sich nur mit ihrem Passwort öffnen, teilen oder herunterladen; die Sperre verschlüsselt sie nicht und schließt keinen bestehenden Freigabelink. Ein Freigabelink zeigt den Text so, wie er beim Erstellen war, läuft automatisch ab und wird gelöscht, wenn Sie das Teilen beenden. Anbieter, Länder, Aufbewahrung und Löschung finden Sie in der Datenschutzerklärung.",
        "link": { "label": "Datenschutzerklärung lesen", "href": "/privacy" }
      },
      {
        "title": "KI-Grenzen und Servicestatus",
        "body": "Ausgewählte externe Modelle erzeugen Antworten, die falsch oder unvollständig sein können. AI Review vergleicht diese Antworten. Externe Prüfung und Websuche sind separate Schritte; die Verfügbarkeit steht auf der Statusseite.",
        "bodyLinks": [{ "text": "Statusseite", "href": "/status?lang=de" }]
      }
    ]
  },
  "es": {
    "eyebrow": "Seguridad y tratamiento de datos",
    "title": "Seguridad y tratamiento de datos",
    "description": "Entiende el acceso a conversaciones, el alcance de compartir y el procesamiento de los proveedores. Elige los controles necesarios y revisa respuestas importantes con el original y las fuentes.",
    "sections": [
      {
        "title": "Funciones que ayudan a proteger tu uso",
        "body": "El acceso a modelos, los límites y las comprobaciones de archivos indican qué se admite. Si se rechaza un archivo, revisa el motivo y prepara una versión legible."
      },
      {
        "title": "Seguridad y tratamiento de datos",
        "body": "El proveedor de IA que redacta una respuesta procesa la pregunta y el material necesarios. Con Auto, Tomverse elige ese proveedor, y algunos pasos auxiliares, como los títulos de conversación, usan un proveedor elegido por Tomverse. Una conversación bloqueada solo se abre, comparte o descarga con su contraseña; el bloqueo no la cifra ni cierra un enlace compartido existente. Un enlace compartido muestra el texto tal como estaba al crearlo, caduca automáticamente y se elimina al desactivar el uso compartido. Consulta la política de privacidad para ver proveedores, países, conservación y eliminación.",
        "link": { "label": "Leer la política de privacidad", "href": "/privacy" }
      },
      {
        "title": "Límites de la IA y estado del servicio",
        "body": "Los modelos externos elegidos generan respuestas que pueden ser incorrectas o incompletas. AI Review compara esas respuestas. La verificación externa y búsqueda web son acciones separadas; consulta el estado del servicio.",
        "bodyLinks": [{ "text": "el estado del servicio", "href": "/status?lang=es" }]
      }
    ]
  },
  "pt": {
    "eyebrow": "Segurança e tratamento de dados",
    "title": "Segurança e tratamento de dados",
    "description": "Entenda o acesso às conversas, o compartilhamento e o processamento dos provedores. Escolha os controles necessários e confira respostas importantes com o original e as fontes.",
    "sections": [
      {
        "title": "Recursos que ajudam a proteger seu uso",
        "body": "O acesso a modelos, os limites e as verificações de arquivos mostram o que é compatível. Se um arquivo for recusado, veja o motivo e prepare uma versão legível."
      },
      {
        "title": "Segurança e tratamento de dados",
        "body": "O provedor de IA que escreve uma resposta processa a pergunta e o material necessários. Com Auto, a Tomverse escolhe esse provedor, e algumas etapas auxiliares, como os títulos das conversas, usam um provedor escolhido pela Tomverse. Uma conversa bloqueada só abre, é compartilhada ou baixada com a senha; o bloqueio não a criptografa nem fecha um link de compartilhamento já existente. Um link de compartilhamento mostra o texto como estava ao ser criado, expira automaticamente na data de expiração mostrada na página compartilhada e é excluído quando você desativa o compartilhamento. Veja a política de privacidade para provedores, países, retenção e exclusão.",
        "link": { "label": "Ler a política de privacidade", "href": "/privacy" }
      },
      {
        "title": "Limites da IA e status do serviço",
        "body": "Os modelos externos escolhidos geram respostas que podem estar erradas ou incompletas. O AI Review compara essas respostas. Verificação externa e busca na web são ações separadas; consulte o status do serviço.",
        "bodyLinks": [{ "text": "status do serviço", "href": "/status?lang=pt" }]
      }
    ]
  }
},
  about: {
  "ko": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "Tomverse 소개",
    "description": "모델을 고르느라 질문을 미루거나, 여러 답변을 복사해 비교하느라 시간을 쓰지 않도록 만들고 있습니다. Tomverse Chat은 질문에 맞는 모델 선택과 질문 다듬기를 돕고, Tomverse Review는 서로 다른 답변을 나란히 살펴보고 검토할 수 있게 합니다.",
    "sections": [
      {
        "title": "질문을 시작하기 쉽게",
        "body": "어떤 모델을 고를지 몰라도, 질문하고 비교하는 경험을 시작할 수 있게 만드는 것이 목표입니다. 공부할 때, 글을 다듬을 때, 자료를 이해할 때처럼 일상에서 필요한 결과에 집중합니다."
      },
      {
        "title": "선택과 판단은 사용자의 손에",
        "body": "질문 개선 제안은 확인하고 채택할 수 있고, 모델도 직접 선택할 수 있습니다. Review에서는 여러 답변을 같은 맥락에서 읽고 인용을 확인하며 더 살펴볼 내용을 판단합니다. 결과를 저장하고 다시 활용하는 일도 같은 경험 안에서 이어집니다."
      },
      {
        "title": "먼저 써보고, 필요에 맞게",
        "body": "Chat과 Review를 먼저 체험하고, 자주 쓰게 될 때 필요한 플랜을 선택하세요. 무료 계정으로 대화를 저장하고 지원되는 공유·파일 기능을 이용할 수 있습니다. 더 많은 사용량이나 모델이 필요하다면 Free·Pro·Max의 제공 범위와 크레딧을 비교해 보세요."
      },
      {
        "title": "운영 주체와 연락처",
        "body": "Tomverse는 tomverse.app의 서비스 및 운영 명칭이며, Tomverse Review를 비롯한 Tomverse의 제품들을 운영합니다. 유료 거래의 법적 판매자는 Stripe 결제 화면, 영수증 또는 인보이스에 표시됩니다. 계정, 결제, 법률 또는 제품 관련 문의는 support@tomverse.app 또는 tomverse.app/support로 접수할 수 있습니다."
      }
    ]
  },
  "en": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "About Tomverse",
    "description": "We’re building Tomverse to reduce the effort of choosing models and comparing answers across separate tools. Tomverse Chat helps with model selection and clearer questions; Tomverse Review lets you read different answers together and examine their differences.",
    "sections": [
      {
        "title": "Make it easier to start a question",
        "body": "Our aim is to help you ask and compare even when you are unsure which model to choose. We focus on useful results for everyday learning, writing and understanding material."
      },
      {
        "title": "Keep you in control",
        "body": "You choose whether to apply question-refinement suggestions and can select a model yourself. Review keeps answers in the same context so you can inspect quotes and decide what deserves another look. Saving and reusing useful results are part of that experience."
      },
      {
        "title": "Try first, choose as needed",
        "body": "Try Chat and Review, then choose a plan as your needs grow. A free account lets you save conversations and use supported sharing and file features. Compare Free, Pro and Max when you need a larger allowance or broader model access."
      },
      {
        "title": "Operator and contact",
        "body": "Tomverse is the service and operating name for tomverse.app, which hosts Tomverse Review and other Tomverse products. The legal seller for a paid transaction is identified on the Stripe Checkout page, receipt, or invoice. Contact support@tomverse.app or use tomverse.app/support for account, billing, legal, or product enquiries."
      }
    ]
  },
  "zh": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "关于 Tomverse",
    "description": "我们希望减少选择模型和在不同工具间复制、比较回答的麻烦。Tomverse Chat 帮助选择模型、让问题更清楚；Tomverse Review 则把不同回答放在一起，便于阅读和比较。",
    "sections": [
      {
        "title": "让提问更容易开始",
        "body": "我们希望即使不知道该选哪个模型，也能开始提问和比较，专注于学习、文字表达和理解资料等日常需要的结果。"
      },
      {
        "title": "由你掌握选择与判断",
        "body": "提问优化建议由你查看并决定是否采用，也可以手动选模型。在 Review 中，用同一上下文阅读回答、查看引文，决定需要深入了解的内容。保存与再次使用结果也属于这套体验。"
      },
      {
        "title": "先体验，再按需选择",
        "body": "先体验 Chat 和 Review，再按需要选择套餐。免费账户可以保存对话，并使用支持的分享与文件功能。需要更多用量或更广的模型范围时，可比较 Free、Pro、Max 的功能与积分额度。"
      },
      {
        "title": "运营方和联系方式",
        "body": "Tomverse 是 tomverse.app 的服务和运营名称，旗下运营 Tomverse Review 等 Tomverse 产品。付费交易的法定销售方标示在 Stripe 结账页、收据或发票上。账户、账单、法律或产品问题可发送至 support@tomverse.app 或 tomverse.app/support。"
      }
    ]
  },
  "zh-Hant": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "關於 Tomverse",
    "description": "我們希望減少選擇模型，以及在不同工具之間複製、比較回答的麻煩。Tomverse Chat 協助選擇模型、讓問題更清楚；Tomverse Review 則把不同的回答放在一起，方便閱讀與比較。",
    "sections": [
      {
        "title": "讓提問更容易開始",
        "body": "我們希望即使不確定該選哪個模型，也能開始提問與比較，專注於學習、文字表達與理解資料等日常需要的結果。"
      },
      {
        "title": "由你掌握選擇與判斷",
        "body": "提問優化建議由你查看並決定是否採用，也可以手動選擇模型。在 Review 中，你能以相同的脈絡閱讀回答、查看引文，決定哪些內容需要再深入了解。儲存與再次使用結果，也是這套體驗的一部分。"
      },
      {
        "title": "先體驗，再按需選擇",
        "body": "先體驗 Chat 和 Review，再依需要選擇方案。免費帳戶可以儲存對話，並使用支援的分享與檔案功能。需要更多用量或更廣的模型範圍時，可比較 Free、Pro、Max 的功能與點數額度。"
      },
      {
        "title": "營運方與聯絡方式",
        "body": "Tomverse 是 tomverse.app 的服務與營運名稱，旗下營運 Tomverse Review 等 Tomverse 產品。付費交易的法定銷售方標示在 Stripe 結帳頁、收據或發票上。帳戶、帳單、法律或產品問題可寄至 support@tomverse.app 或 tomverse.app/support。"
      }
    ]
  },
  "fr": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "À propos de Tomverse",
    "description": "Nous développons Tomverse pour simplifier le choix des modèles et la comparaison de réponses entre plusieurs outils. Tomverse Chat aide à choisir un modèle et à clarifier les questions ; Tomverse Review réunit les réponses pour en examiner les différences.",
    "sections": [
      {
        "title": "Poser une question plus facilement",
        "body": "Notre objectif est de vous aider à poser des questions et comparer sans devoir connaître chaque modèle. Nous privilégions des résultats utiles pour apprendre, écrire et comprendre des documents."
      },
      {
        "title": "Vous gardez la main",
        "body": "Vous décidez d’appliquer les suggestions et pouvez choisir un modèle vous-même. Review rassemble les réponses dans le même contexte pour examiner les citations et choisir quoi approfondir. Vous pouvez ensuite conserver et réutiliser les résultats utiles."
      },
      {
        "title": "Essayez, puis choisissez selon vos besoins",
        "body": "Essayez Chat et Review, puis choisissez une offre selon vos besoins. Un compte gratuit permet de conserver les conversations et d’utiliser les fonctions de partage et de fichiers prises en charge. Comparez Free, Pro et Max si vous avez besoin de plus de crédits ou d’un accès plus large aux modèles."
      },
      {
        "title": "Operator and contact",
        "body": "Tomverse is the service and operating name for tomverse.app, which hosts Tomverse Review and other Tomverse products. The legal seller for a paid transaction is identified on the Stripe Checkout page, receipt, or invoice. Contact support@tomverse.app or use tomverse.app/support for account, billing, legal, or product enquiries.",
        "lang": "en"
      }
    ]
  },
  "de": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "Über Tomverse",
    "description": "Wir entwickeln Tomverse, um Modellwahl und Antwortvergleiche über mehrere Werkzeuge zu vereinfachen. Tomverse Chat hilft bei der Auswahl und bei klareren Fragen; Tomverse Review zeigt unterschiedliche Antworten zusammen und macht ihre Unterschiede sichtbar.",
    "sections": [
      {
        "title": "Fragen leichter beginnen",
        "body": "Wir möchten Fragen und Vergleiche auch ohne genaue Modellkenntnis erleichtern. Im Mittelpunkt stehen Ergebnisse für Lernen, Schreiben und das Verstehen von Material."
      },
      {
        "title": "Sie behalten die Kontrolle",
        "body": "Sie entscheiden über Vorschläge und können Modelle selbst wählen. Review hält Antworten im selben Kontext, damit Sie Zitate prüfen und weitere Fragen auswählen können. Nützliche Ergebnisse lassen sich speichern und wiederverwenden."
      },
      {
        "title": "Erst testen, dann nach Bedarf wählen",
        "body": "Testen Sie Chat und Review und wählen Sie einen Tarif passend zu Ihrem Bedarf. Mit einem kostenlosen Konto speichern Sie Gespräche und nutzen unterstützte Freigabe- und Dateifunktionen. Vergleichen Sie Free, Pro und Max für mehr Kontingent oder einen breiteren Modellzugriff."
      },
      {
        "title": "Operator and contact",
        "body": "Tomverse is the service and operating name for tomverse.app, which hosts Tomverse Review and other Tomverse products. The legal seller for a paid transaction is identified on the Stripe Checkout page, receipt, or invoice. Contact support@tomverse.app or use tomverse.app/support for account, billing, legal, or product enquiries.",
        "lang": "en"
      }
    ]
  },
  "es": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "Acerca de Tomverse",
    "description": "Creamos Tomverse para reducir el esfuerzo de elegir modelos y comparar respuestas entre herramientas. Tomverse Chat ayuda a elegir un modelo y formular preguntas más claras; Tomverse Review reúne distintas respuestas para examinar sus diferencias.",
    "sections": [
      {
        "title": "Que empezar sea más fácil",
        "body": "Queremos ayudarte a preguntar y comparar aunque no sepas qué modelo elegir. Nos centramos en resultados útiles para aprender, escribir y entender materiales."
      },
      {
        "title": "Tú mantienes el control",
        "body": "Tú decides si aplicar sugerencias y puedes elegir el modelo. Review reúne respuestas en el mismo contexto para revisar citas y decidir qué profundizar. También puedes guardar y reutilizar resultados útiles."
      },
      {
        "title": "Prueba y elige según tus necesidades",
        "body": "Prueba Chat y Review y elige un plan según tus necesidades. Una cuenta gratuita permite guardar conversaciones y usar las funciones compatibles para compartir y trabajar con archivos. Compara Free, Pro y Max si necesitas más uso o acceso a más modelos."
      },
      {
        "title": "Operator and contact",
        "body": "Tomverse is the service and operating name for tomverse.app, which hosts Tomverse Review and other Tomverse products. The legal seller for a paid transaction is identified on the Stripe Checkout page, receipt, or invoice. Contact support@tomverse.app or use tomverse.app/support for account, billing, legal, or product enquiries.",
        "lang": "en"
      }
    ]
  },
  "pt": {
    firstScreen: true,
    "eyebrow": "Tomverse",
    "title": "Sobre o Tomverse",
    "description": "Criamos o Tomverse para reduzir o esforço de escolher modelos e comparar respostas entre ferramentas. O Tomverse Chat ajuda na escolha e na clareza das perguntas; o Tomverse Review reúne respostas diferentes para examinar suas diferenças.",
    "sections": [
      {
        "title": "Facilitar o primeiro passo",
        "body": "Queremos ajudar você a perguntar e comparar mesmo sem saber qual modelo escolher. Priorizamos resultados úteis para aprender, escrever e entender materiais."
      },
      {
        "title": "Você mantém o controle",
        "body": "Você decide se aplica sugestões e pode escolher o modelo. O Review reúne respostas no mesmo contexto para examinar citações e decidir o que aprofundar. Também é possível salvar e reutilizar resultados úteis."
      },
      {
        "title": "Experimente e escolha conforme a necessidade",
        "body": "Experimente Chat e Review e escolha um plano conforme suas necessidades. Uma conta gratuita permite salvar conversas e usar os recursos compatíveis de compartilhamento e arquivos. Compare Free, Pro e Max quando precisar de mais créditos ou acesso a mais modelos."
      },
      {
        "title": "Operator and contact",
        "body": "Tomverse is the service and operating name for tomverse.app, which hosts Tomverse Review and other Tomverse products. The legal seller for a paid transaction is identified on the Stripe Checkout page, receipt, or invoice. Contact support@tomverse.app or use tomverse.app/support for account, billing, legal, or product enquiries.",
        "lang": "en"
      }
    ]
  }
},
  support: {
    en: {
      eyebrow: "Support",
      title: "Support",
      description: "Get help with accounts, model access, files, sharing, active subscriptions, cancellation, refunds, and product feedback.",
      sections: [
        { title: "Help Centre", body: "Start with the Help Centre for common setup and troubleshooting guidance.", bullets: ["Login and OAuth issues", "File upload troubleshooting", "Model access and limits"] },
        { title: "PDF and Office troubleshooting", body: "If a PDF or Office file fails, check that it is not password-protected, corrupted, too large, or a scanned image without extractable text. Re-exporting the document as PDF, reducing the file size, or pasting the key text directly often resolves the issue.", bullets: ["Images, PDFs, Office files, text files, and Google Drive files are supported after login.", "Guest mode does not support attachments.", "Attach up to 10 files, 50 MB each."] },
        { title: "Contact support", body: "For account-specific issues, include your account email, approximate time, browser, and any trace ID shown in the product." },
      ],
      cta: { label: "Open Help Centre", href: "/support/help-centre" },
    },
    ko: {
      eyebrow: "지원",
      title: "지원",
      description: "계정, 모델 접근, 파일, 공유, 유료 구독, 취소, 환불 및 제품 피드백에 대한 도움을 받을 수 있습니다.",
      sections: [
        { title: "Help Centre", body: "일반적인 설정과 문제 해결은 Help Centre에서 먼저 확인할 수 있습니다.", bullets: ["로그인 및 OAuth 문제", "파일 업로드 문제", "모델 접근과 제한"] },
        { title: "지원 문의", body: "계정별 문제는 계정 이메일, 발생 시간, 브라우저, 제품에 표시된 추적 ID를 함께 보내주시면 더 빠르게 확인할 수 있습니다." },
      ],
      cta: { label: "Help Centre 열기", href: "/support/help-centre" },
    },
    zh: {
      eyebrow: "支持",
      title: "支持",
      description: "获取账户、模型访问、文件、分享、付费订阅、取消、退款和产品反馈方面的帮助。",
      sections: [
        { title: "Help Centre", body: "常见设置和故障排查可先查看 Help Centre。", bullets: ["登录和 OAuth 问题", "文件上传排查", "模型访问和限制"] },
        { title: "联系支持", body: "对于账户相关问题，请提供账户邮箱、发生时间、浏览器以及产品中显示的追踪 ID。" },
      ],
      cta: { label: "打开 Help Centre", href: "/support/help-centre" },
    },
    "zh-Hant": {
      eyebrow: "支援",
      title: "支援",
      description: "取得帳戶、模型存取、檔案、分享、付費訂閱、取消、退款與產品意見回饋方面的協助。",
      sections: [
        { title: "Help Centre", body: "常見的設定與疑難排解可先查看 Help Centre。", bullets: ["登入與 OAuth 問題", "檔案上傳疑難排解", "模型存取與限制"] },
        { title: "聯絡支援", body: "帳戶相關問題，請提供帳戶電子郵件、發生時間、瀏覽器，以及產品中顯示的追蹤 ID。" },
      ],
      cta: { label: "開啟 Help Centre", href: "/support/help-centre" },
    },
  },
} satisfies Record<
  string,
  { en: MarketingInfoCopy } & Partial<Record<Language, MarketingInfoCopy>>
>;

export const focusedSafetyPages = {
  "approach": {
    "ko": {
      "eyebrow": "안전과 데이터 처리",
      "title": "사용 중 나를 보호하는 기능",
      "description": "모델 이용 범위와 사용량, 파일 형식·용량 검사를 통해 사용할 수 있는 기능과 제한을 안내합니다. 지원되지 않는 파일은 이유를 확인하고 읽을 수 있는 형식으로 다시 준비할 수 있습니다.",
      "sections": [
        {
          "title": "사용 중 나를 보호하는 기능",
          "body": "모델 이용 범위와 사용량, 파일 형식·용량 검사를 통해 사용할 수 있는 기능과 제한을 안내합니다. 지원되지 않는 파일은 이유를 확인하고 읽을 수 있는 형식으로 다시 준비할 수 있습니다."
        }
      ]
    },
    "en": {
      "eyebrow": "Safety and data handling",
      "title": "Controls that help protect your use",
      "description": "Model access, usage limits and file checks show what is supported. If a file is not supported, check the reason and prepare a readable version.",
      "sections": [
        {
          "title": "Controls that help protect your use",
          "body": "Model access, usage limits and file checks show what is supported. If a file is not supported, check the reason and prepare a readable version."
        }
      ]
    },
    "zh": {
      "eyebrow": "安全与数据处理",
      "title": "帮助保护使用过程的功能",
      "description": "模型范围、用量限制及文件检查会说明支持条件。文件不支持时，可查看原因并准备可读取版本。",
      "sections": [
        {
          "title": "帮助保护使用过程的功能",
          "body": "模型范围、用量限制及文件检查会说明支持条件。文件不支持时，可查看原因并准备可读取版本。"
        }
      ]
    },
    "zh-Hant": {
      "eyebrow": "安全與資料處理",
      "title": "協助保護使用過程的功能",
      "description": "模型範圍、用量限制及檔案檢查會說明支援條件。檔案不受支援時，可查看原因並準備可讀取的版本。",
      "sections": [
        {
          "title": "協助保護使用過程的功能",
          "body": "模型範圍、用量限制及檔案檢查會說明支援條件。檔案不受支援時，可查看原因並準備可讀取的版本。"
        }
      ]
    },
    "fr": {
      "eyebrow": "Sécurité et traitement des données",
      "title": "Les contrôles qui protègent votre usage",
      "description": "L’accès aux modèles, les limites d’usage et les contrôles de fichiers précisent ce qui est pris en charge. En cas de refus, consultez le motif et préparez un fichier lisible.",
      "sections": [
        {
          "title": "Les contrôles qui protègent votre usage",
          "body": "L’accès aux modèles, les limites d’usage et les contrôles de fichiers précisent ce qui est pris en charge. En cas de refus, consultez le motif et préparez un fichier lisible."
        }
      ]
    },
    "de": {
      "eyebrow": "Sicherheit und Datenverarbeitung",
      "title": "Schutzfunktionen bei der Nutzung",
      "description": "Modellzugriff, Nutzungslimits und Dateiprüfungen zeigen die unterstützten Möglichkeiten. Prüfen Sie bei abgelehnten Dateien den Grund und erstellen Sie eine lesbare Fassung.",
      "sections": [
        {
          "title": "Schutzfunktionen bei der Nutzung",
          "body": "Modellzugriff, Nutzungslimits und Dateiprüfungen zeigen die unterstützten Möglichkeiten. Prüfen Sie bei abgelehnten Dateien den Grund und erstellen Sie eine lesbare Fassung."
        }
      ]
    },
    "es": {
      "eyebrow": "Seguridad y tratamiento de datos",
      "title": "Funciones que ayudan a proteger tu uso",
      "description": "El acceso a modelos, los límites y las comprobaciones de archivos indican qué se admite. Si se rechaza un archivo, revisa el motivo y prepara una versión legible.",
      "sections": [
        {
          "title": "Funciones que ayudan a proteger tu uso",
          "body": "El acceso a modelos, los límites y las comprobaciones de archivos indican qué se admite. Si se rechaza un archivo, revisa el motivo y prepara una versión legible."
        }
      ]
    },
    "pt": {
      "eyebrow": "Segurança e tratamento de dados",
      "title": "Recursos que ajudam a proteger seu uso",
      "description": "O acesso a modelos, os limites e as verificações de arquivos mostram o que é compatível. Se um arquivo for recusado, veja o motivo e prepare uma versão legível.",
      "sections": [
        {
          "title": "Recursos que ajudam a proteger seu uso",
          "body": "O acesso a modelos, os limites e as verificações de arquivos mostram o que é compatível. Se um arquivo for recusado, veja o motivo e prepare uma versão legível."
        }
      ]
    }
  },
  "securityPrivacy": {
    "ko": {
      "eyebrow": "안전과 데이터 처리",
      "title": "보안과 데이터 처리",
      "description": "답변을 만드는 AI 공급자는 그 답변에 필요한 질문과 자료를 처리합니다. Auto를 쓰면 Tomverse가 공급자를 고르고, 대화 제목 만들기 같은 일부 보조 단계는 Tomverse가 정한 공급자가 처리합니다. 대화를 잠그면 비밀번호를 입력해야 열고 공유·다운로드할 수 있으며, 잠금은 대화를 암호화하지 않고, 이미 만든 공유 링크도 닫지 않습니다. 공유 링크는 만든 시점의 대화 텍스트를 보여 주고, 공유된 페이지에 표시된 만료일에 자동으로 만료되며, 공유를 끄면 삭제됩니다. 공급자와 국가, 보관과 삭제는 개인정보 처리방침에서 확인하세요.",
      "sections": [
        {
          "title": "보안과 데이터 처리",
          "body": "답변을 만드는 AI 공급자는 그 답변에 필요한 질문과 자료를 처리합니다. Auto를 쓰면 Tomverse가 공급자를 고르고, 대화 제목 만들기 같은 일부 보조 단계는 Tomverse가 정한 공급자가 처리합니다. 대화를 잠그면 비밀번호를 입력해야 열고 공유·다운로드할 수 있으며, 잠금은 대화를 암호화하지 않고, 이미 만든 공유 링크도 닫지 않습니다. 공유 링크는 만든 시점의 대화 텍스트를 보여 주고, 공유된 페이지에 표시된 만료일에 자동으로 만료되며, 공유를 끄면 삭제됩니다. 공급자와 국가, 보관과 삭제는 개인정보 처리방침에서 확인하세요.",
          "link": { "label": "개인정보 처리방침 보기", "href": "/privacy" }
        }
      ]
    },
    "en": {
      "eyebrow": "Safety and data handling",
      "title": "Security and data handling",
      "description": "The AI provider that writes an answer processes the question and material needed for it. With Auto, Tomverse chooses that provider, and some helper steps such as conversation titles use a provider Tomverse chooses. Locking a conversation means its password is needed to open, share or download it; locking does not encrypt it or close a share link that already exists. A share link shows the conversation's text as it was when you created it, expires automatically on the expiry date shown on the shared page and is deleted when you turn sharing off. Read the privacy policy for providers, countries, retention and deletion.",
      "sections": [
        {
          "title": "Security and data handling",
          "body": "The AI provider that writes an answer processes the question and material needed for it. With Auto, Tomverse chooses that provider, and some helper steps such as conversation titles use a provider Tomverse chooses. Locking a conversation means its password is needed to open, share or download it; locking does not encrypt it or close a share link that already exists. A share link shows the conversation's text as it was when you created it, expires automatically on the expiry date shown on the shared page and is deleted when you turn sharing off. Read the privacy policy for providers, countries, retention and deletion.",
          "link": { "label": "Read the privacy policy", "href": "/privacy" }
        }
      ]
    },
    "zh": {
      "eyebrow": "安全与数据处理",
      "title": "安全与数据处理",
      "description": "生成回答的 AI 提供商会处理该回答所需的问题和资料。使用 Auto 时由 Tomverse 选择提供商，生成对话标题等部分辅助步骤由 Tomverse 选定的提供商处理。锁定对话后，需要输入密码才能打开、分享或下载；锁定不会加密对话，也不会关闭已存在的分享链接。分享链接显示创建时的对话文字，会自动过期，关闭分享后即删除。提供商、所在国家、保留和删除详情请查看隐私政策。",
      "sections": [
        {
          "title": "安全与数据处理",
          "body": "生成回答的 AI 提供商会处理该回答所需的问题和资料。使用 Auto 时由 Tomverse 选择提供商，生成对话标题等部分辅助步骤由 Tomverse 选定的提供商处理。锁定对话后，需要输入密码才能打开、分享或下载；锁定不会加密对话，也不会关闭已存在的分享链接。分享链接显示创建时的对话文字，会自动过期，关闭分享后即删除。提供商、所在国家、保留和删除详情请查看隐私政策。",
          "link": { "label": "查看隐私政策", "href": "/privacy" }
        }
      ]
    },
    "zh-Hant": {
      "eyebrow": "安全與資料處理",
      "title": "安全與資料處理",
      "description": "生成回答的 AI 供應商會處理該回答所需的問題和資料。使用 Auto 時由 Tomverse 選擇供應商，產生對話標題等部分輔助步驟由 Tomverse 選定的供應商處理。鎖定對話後，需要輸入密碼才能開啟、分享或下載；鎖定不會加密對話，也不會關閉已存在的分享連結。分享連結顯示建立時的對話文字，會自動過期，關閉分享後即刪除。供應商、所在國家、保留與刪除詳情請查看隱私權政策。",
      "sections": [
        {
          "title": "安全與資料處理",
          "body": "生成回答的 AI 供應商會處理該回答所需的問題和資料。使用 Auto 時由 Tomverse 選擇供應商，產生對話標題等部分輔助步驟由 Tomverse 選定的供應商處理。鎖定對話後，需要輸入密碼才能開啟、分享或下載；鎖定不會加密對話，也不會關閉已存在的分享連結。分享連結顯示建立時的對話文字，會自動過期，關閉分享後即刪除。供應商、所在國家、保留與刪除詳情請查看隱私權政策。",
          "link": { "label": "查看隱私權政策", "href": "/privacy" }
        }
      ]
    },
    "fr": {
      "eyebrow": "Sécurité et traitement des données",
      "title": "Sécurité et traitement des données",
      "description": "Le fournisseur d’IA qui rédige une réponse traite la question et les documents nécessaires. Avec Auto, Tomverse choisit ce fournisseur, et certaines étapes d’assistance, comme les titres de conversation, utilisent un fournisseur choisi par Tomverse. Une conversation verrouillée ne s’ouvre, ne se partage et ne se télécharge qu’avec son mot de passe ; le verrou ne la chiffre pas et ne ferme pas un lien de partage déjà créé. Un lien de partage montre le texte tel qu’il était à sa création, expire automatiquement à la date d’expiration affichée sur la page partagée et est supprimé quand vous désactivez le partage. Consultez la politique de confidentialité pour les fournisseurs, les pays, la conservation et la suppression.",
      "sections": [
        {
          "title": "Sécurité et traitement des données",
          "body": "Le fournisseur d’IA qui rédige une réponse traite la question et les documents nécessaires. Avec Auto, Tomverse choisit ce fournisseur, et certaines étapes d’assistance, comme les titres de conversation, utilisent un fournisseur choisi par Tomverse. Une conversation verrouillée ne s’ouvre, ne se partage et ne se télécharge qu’avec son mot de passe ; le verrou ne la chiffre pas et ne ferme pas un lien de partage déjà créé. Un lien de partage montre le texte tel qu’il était à sa création, expire automatiquement à la date d’expiration affichée sur la page partagée et est supprimé quand vous désactivez le partage. Consultez la politique de confidentialité pour les fournisseurs, les pays, la conservation et la suppression.",
          "link": { "label": "Lire la politique de confidentialité", "href": "/privacy" }
        }
      ]
    },
    "de": {
      "eyebrow": "Sicherheit und Datenverarbeitung",
      "title": "Sicherheit und Datenverarbeitung",
      "description": "Der KI-Anbieter, der eine Antwort schreibt, verarbeitet die dafür nötige Frage und das Material. Mit Auto wählt Tomverse diesen Anbieter, und einige Hilfsschritte wie Unterhaltungstitel nutzen einen von Tomverse gewählten Anbieter. Eine gesperrte Unterhaltung lässt sich nur mit ihrem Passwort öffnen, teilen oder herunterladen; die Sperre verschlüsselt sie nicht und schließt keinen bestehenden Freigabelink. Ein Freigabelink zeigt den Text so, wie er beim Erstellen war, läuft automatisch ab und wird gelöscht, wenn Sie das Teilen beenden. Anbieter, Länder, Aufbewahrung und Löschung finden Sie in der Datenschutzerklärung.",
      "sections": [
        {
          "title": "Sicherheit und Datenverarbeitung",
          "body": "Der KI-Anbieter, der eine Antwort schreibt, verarbeitet die dafür nötige Frage und das Material. Mit Auto wählt Tomverse diesen Anbieter, und einige Hilfsschritte wie Unterhaltungstitel nutzen einen von Tomverse gewählten Anbieter. Eine gesperrte Unterhaltung lässt sich nur mit ihrem Passwort öffnen, teilen oder herunterladen; die Sperre verschlüsselt sie nicht und schließt keinen bestehenden Freigabelink. Ein Freigabelink zeigt den Text so, wie er beim Erstellen war, läuft automatisch ab und wird gelöscht, wenn Sie das Teilen beenden. Anbieter, Länder, Aufbewahrung und Löschung finden Sie in der Datenschutzerklärung.",
          "link": { "label": "Datenschutzerklärung lesen", "href": "/privacy" }
        }
      ]
    },
    "es": {
      "eyebrow": "Seguridad y tratamiento de datos",
      "title": "Seguridad y tratamiento de datos",
      "description": "El proveedor de IA que redacta una respuesta procesa la pregunta y el material necesarios. Con Auto, Tomverse elige ese proveedor, y algunos pasos auxiliares, como los títulos de conversación, usan un proveedor elegido por Tomverse. Una conversación bloqueada solo se abre, comparte o descarga con su contraseña; el bloqueo no la cifra ni cierra un enlace compartido existente. Un enlace compartido muestra el texto tal como estaba al crearlo, caduca automáticamente y se elimina al desactivar el uso compartido. Consulta la política de privacidad para ver proveedores, países, conservación y eliminación.",
      "sections": [
        {
          "title": "Seguridad y tratamiento de datos",
          "body": "El proveedor de IA que redacta una respuesta procesa la pregunta y el material necesarios. Con Auto, Tomverse elige ese proveedor, y algunos pasos auxiliares, como los títulos de conversación, usan un proveedor elegido por Tomverse. Una conversación bloqueada solo se abre, comparte o descarga con su contraseña; el bloqueo no la cifra ni cierra un enlace compartido existente. Un enlace compartido muestra el texto tal como estaba al crearlo, caduca automáticamente y se elimina al desactivar el uso compartido. Consulta la política de privacidad para ver proveedores, países, conservación y eliminación.",
          "link": { "label": "Leer la política de privacidad", "href": "/privacy" }
        }
      ]
    },
    "pt": {
      "eyebrow": "Segurança e tratamento de dados",
      "title": "Segurança e tratamento de dados",
      "description": "O provedor de IA que escreve uma resposta processa a pergunta e o material necessários. Com Auto, a Tomverse escolhe esse provedor, e algumas etapas auxiliares, como os títulos das conversas, usam um provedor escolhido pela Tomverse. Uma conversa bloqueada só abre, é compartilhada ou baixada com a senha; o bloqueio não a criptografa nem fecha um link de compartilhamento já existente. Um link de compartilhamento mostra o texto como estava ao ser criado, expira automaticamente na data de expiração mostrada na página compartilhada e é excluído quando você desativa o compartilhamento. Veja a política de privacidade para provedores, países, retenção e exclusão.",
      "sections": [
        {
          "title": "Segurança e tratamento de dados",
          "body": "O provedor de IA que escreve uma resposta processa a pergunta e o material necessários. Com Auto, a Tomverse escolhe esse provedor, e algumas etapas auxiliares, como os títulos das conversas, usam um provedor escolhido pela Tomverse. Uma conversa bloqueada só abre, é compartilhada ou baixada com a senha; o bloqueio não a criptografa nem fecha um link de compartilhamento já existente. Um link de compartilhamento mostra o texto como estava ao ser criado, expira automaticamente na data de expiração mostrada na página compartilhada e é excluído quando você desativa o compartilhamento. Veja a política de privacidade para provedores, países, retenção e exclusão.",
          "link": { "label": "Ler a política de privacidade", "href": "/privacy" }
        }
      ]
    }
  },
  "trustTransparency": {
    "ko": {
      "eyebrow": "안전과 데이터 처리",
      "title": "AI의 한계와 서비스 상태",
      "description": "답변은 선택한 외부 AI 모델이 생성하며 틀리거나 빠진 내용이 있을 수 있습니다. AI Review는 답변끼리 비교하는 기능입니다. 추가 사실 확인과 웹 검색은 별도 작업이며, 현재 모델 제공 상태는 서비스 상태 페이지에서 확인할 수 있습니다.",
      "sections": [
        {
          "title": "AI의 한계와 서비스 상태",
          "body": "답변은 선택한 외부 AI 모델이 생성하며 틀리거나 빠진 내용이 있을 수 있습니다. AI Review는 답변끼리 비교하는 기능입니다. 추가 사실 확인과 웹 검색은 별도 작업이며, 현재 모델 제공 상태는 서비스 상태 페이지에서 확인할 수 있습니다."
        }
      ]
    },
    "en": {
      "eyebrow": "Safety and data handling",
      "title": "AI limitations and service status",
      "description": "Answers come from the selected external AI models and can be wrong or incomplete. AI Review compares those answers. External checks and web search are separate actions; see the service-status page for current availability.",
      "sections": [
        {
          "title": "AI limitations and service status",
          "body": "Answers come from the selected external AI models and can be wrong or incomplete. AI Review compares those answers. External checks and web search are separate actions; see the service-status page for current availability."
        }
      ]
    },
    "zh": {
      "eyebrow": "安全与数据处理",
      "title": "AI 局限与服务状态",
      "description": "回答由所选外部 AI 模型生成，可能错误或遗漏。AI Review 比较这些回答，外部核实与网页搜索是独立操作。当前可用状态请查看服务状态页。",
      "sections": [
        {
          "title": "AI 局限与服务状态",
          "body": "回答由所选外部 AI 模型生成，可能错误或遗漏。AI Review 比较这些回答，外部核实与网页搜索是独立操作。当前可用状态请查看服务状态页。"
        }
      ]
    },
    "zh-Hant": {
      "eyebrow": "安全與資料處理",
      "title": "AI 限制與服務狀態",
      "description": "回答由所選的外部 AI 模型生成，可能有誤或遺漏。AI Review 會比較這些回答，外部查證與網頁搜尋則是獨立的操作。目前的可用狀態請查看服務狀態頁。",
      "sections": [
        {
          "title": "AI 限制與服務狀態",
          "body": "回答由所選的外部 AI 模型生成，可能有誤或遺漏。AI Review 會比較這些回答，外部查證與網頁搜尋則是獨立的操作。目前的可用狀態請查看服務狀態頁。"
        }
      ]
    },
    "fr": {
      "eyebrow": "Sécurité et traitement des données",
      "title": "Limites de l’IA et état du service",
      "description": "Les modèles externes choisis génèrent les réponses, qui peuvent être erronées ou incomplètes. AI Review compare ces réponses. Vérifications externes et recherche web sont distinctes ; consultez l’état du service.",
      "sections": [
        {
          "title": "Limites de l’IA et état du service",
          "body": "Les modèles externes choisis génèrent les réponses, qui peuvent être erronées ou incomplètes. AI Review compare ces réponses. Vérifications externes et recherche web sont distinctes ; consultez l’état du service."
        }
      ]
    },
    "de": {
      "eyebrow": "Sicherheit und Datenverarbeitung",
      "title": "KI-Grenzen und Servicestatus",
      "description": "Ausgewählte externe Modelle erzeugen Antworten, die falsch oder unvollständig sein können. AI Review vergleicht diese Antworten. Externe Prüfung und Websuche sind separate Schritte; die Verfügbarkeit steht auf der Statusseite.",
      "sections": [
        {
          "title": "KI-Grenzen und Servicestatus",
          "body": "Ausgewählte externe Modelle erzeugen Antworten, die falsch oder unvollständig sein können. AI Review vergleicht diese Antworten. Externe Prüfung und Websuche sind separate Schritte; die Verfügbarkeit steht auf der Statusseite."
        }
      ]
    },
    "es": {
      "eyebrow": "Seguridad y tratamiento de datos",
      "title": "Límites de la IA y estado del servicio",
      "description": "Los modelos externos elegidos generan respuestas que pueden ser incorrectas o incompletas. AI Review compara esas respuestas. La verificación externa y búsqueda web son acciones separadas; consulta el estado del servicio.",
      "sections": [
        {
          "title": "Límites de la IA y estado del servicio",
          "body": "Los modelos externos elegidos generan respuestas que pueden ser incorrectas o incompletas. AI Review compara esas respuestas. La verificación externa y búsqueda web son acciones separadas; consulta el estado del servicio."
        }
      ]
    },
    "pt": {
      "eyebrow": "Segurança e tratamento de dados",
      "title": "Limites da IA e status do serviço",
      "description": "Os modelos externos escolhidos geram respostas que podem estar erradas ou incompletas. O AI Review compara essas respostas. Verificação externa e busca na web são ações separadas; consulte o status do serviço.",
      "sections": [
        {
          "title": "Limites da IA e status do serviço",
          "body": "Os modelos externos escolhidos geram respostas que podem estar erradas ou incompletas. O AI Review compara essas respostas. Verificação externa e busca na web são ações separadas; consulte o status do serviço."
        }
      ]
    }
  }
} satisfies Record<
  string,
  { en: MarketingInfoCopy } & Partial<Record<Language, MarketingInfoCopy>>
>;
