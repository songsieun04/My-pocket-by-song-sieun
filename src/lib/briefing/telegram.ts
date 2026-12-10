import "server-only";

export function isTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

/** 텔레그램 봇으로 HTML 메시지 전송. 실패하면 예외 */
export async function sendTelegramMessage(html: string): Promise<number> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID 가 설정되지 않았어요");

  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: html,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => null)) as
    | { ok: true; result: { message_id: number } }
    | { ok: false; description?: string }
    | null;
  if (!res.ok || !data?.ok) {
    // 토큰이 URL 에 들어 있으므로 에러 메시지에 URL 을 넣지 않음
    throw new Error(`텔레그램 전송 실패 (${res.status}): ${(data && !data.ok && data.description) || "알 수 없는 오류"}`);
  }
  return data.result.message_id;
}
