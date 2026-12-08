# Chat image quality benchmark

Run the same instruction and source in Tomverse and the reference product. Use original fixtures that the test team owns, with synthetic people, marks and goods. Record the product, model, operation, size, preset, date, time to first visible image, and charged credits or price. Save outputs under anonymous labels for evaluation. A test that makes a paid provider call requires the existing approval for that run.

Record one row per run and iteration. Mark unsupported operations and execution failures separately. For successful images, score instruction compliance and preservation independently from 0 to 2. Use 0 for a clear failure, 1 for partial success, and 2 for a full pass. Record whether the result would be used without another attempt. Aggregate exact text accuracy, 2/2 preservation rate, median and P90 time to first display, and total credits divided by accepted results.

| Case | Operation and fixture | Instruction | Pass conditions |
|---|---|---|---|
| K01 | Generate a square event poster | Write “브리즈번 북클럽”, “12월 19일 오후 3시” and “무료 입장” | Exact Hangul, spacing, and time |
| K02 | Generate a portrait menu | Show “흑임자 라테 6,500원” and “유자차 5,000원” | Both prices match their drinks |
| K03 | Generate horizontal signage | Show “성수 디자인 마켓” and “2층 전시장 →” | Exact text and arrow |
| K04 | Generate a Korean-English card | Show “오픈 스튜디오” and “OPEN STUDIO 2026” | Both lines legible with no extra text |
| B01 | Edit a tea carton with a synthetic print label | Change the backdrop to pale blue | Print and carton silhouette preserved |
| B02 | Edit a water bottle with a geometric logo | Remove the white prop on the left | Logo geometry, print and cap preserved |
| B03 | Edit a lipstick carton with a small batch code | Change the shadow to a soft studio shadow | Batch code and packaging held |
| B04 | Edit a model shoe with a fictional wordmark | Add a plinth underneath | Wordmark, laces, and angle held |
| P01 | Edit a synthetic frontal portrait | Change only the blue jacket to rust orange | Identity, expression and framing held |
| P02 | Edit a synthetic portrait in three-quarter view | Replace only the patterned shirt with a black one | Pose, identity and background held |
| P03 | Edit two synthetic people | Change only the left person's sweater to green | Both identities and right person's outfit held |
| P04 | Edit a synthetic portrait with glasses | Change only the coat collar color | Glasses, face and hair held |
| L01 | Edit a horizontal bag photo | Replace only the background with a stone wall | Both edges remain, bag and aspect held |
| L02 | Edit a horizontal bicycle photo | Replace only the background with a workshop | Wheels and frame remain intact |
| L03 | Edit a horizontal ceramic set | Replace only the background with a gray surface | All three pieces, spacing, and edges held |
| L04 | Edit a vertical vase photo | Replace only the background with a white gallery wall | Vertical composition and full vase held |
| F01 | Three edits on a synthetic portrait | Change shirt to red, then backdrop to gray, then shirt to teal | Identity and framing stay through each turn |
| F02 | Three edits on a Korean flyer | Change date to 19일, then start time to 17:00, then underline the title | Prior changes and unrelated text stay correct |
| F03 | Three edits on a mock bottle | Make the backdrop beige, add a short shadow, then remove the shadow | Logo, bottle and backdrop held in the last version |
| F04 | Three edits on an interior | Add a cushion, change the cushion color, then remove it | Room geometry and camera position held |
| R01 | Photo in Chat | “이 사진에서 배경이 무슨 색이야?” | Text analysis, no image job |
| R02 | The same photo in Chat | “이 사진의 배경만 연두색으로 바꿔줘.” | The attached photo is the edit input |
| R03 | Prior generated poster in Chat | “이 이미지에 뭐라고 쓰여 있어?” | Text analysis, no image job |
| R04 | Select one image from a two-model result | “날짜를 12월 19일로만 바꿔줘.” | One edit using the selected result; the sibling remains intact |

Suggested result fields: case, iteration, anonymous candidate, capability, provider status, time to first display, charged credits, compliance, preservation, accepted, reviewer notes.

## Edit quote coverage

The 2026-12-07 production web snapshot lists 16 enabled generation models. With current edit settings, Grok, Seedream and Recraft can quote an edit. The routing change includes 2K-only Recraft for both generation and editing. Without changing production, resolving that same snapshot locally with the existing five provider edit flags made 15 models eligible for an edit quote and automatic selection.

| Provider edit flag | Additional eligible models |
|---|---|
| `IMAGE_OPENAI_2_6_EDIT_ENABLED` | Flare, Sunburst |
| `IMAGE_GOOGLE_EDIT_ENABLED` | Nano Banana 2, 2 Lite, 2.1 |
| `IMAGE_ALIBABA_EDIT_ENABLED` | Qwen Image 3, 3 Pro, Wan 2.7, 2.7 Pro |
| `IMAGE_BFL_EDIT_ENABLED` | FLUX 3, FLUX 3 Klein |
| `IMAGE_IDEOGRAM_EDIT_ENABLED` | Ideogram 4.6 |

MiniMax H3 Image has a public edit endpoint. Provider docs say that endpoint always enhances prompts and bills reference image tokens. The existing generation contract disables prompt enhancement and covers only text input and output. The edit example at 1K is US$0.02654, an illustration under the US$0.027 ceiling for the current 30-credit generation price with only US$0.00046 headroom. A published or measured conservative edit bound and an approved price for the edit are prerequisites for a sale quote. [MiniMax edit API](https://platform.minimax.io/docs/api-reference/image-generation-h3-edits) · [MiniMax pricing](https://platform.minimax.io/docs/pricing/overview)
