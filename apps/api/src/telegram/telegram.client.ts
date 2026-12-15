/** Error from the Bot API, with the fields the sender acts on. */
export class TelegramError extends Error {
  constructor(
    readonly status: number,
    readonly description: string,
    readonly retryAfter?: number,
    /** A group that became a supergroup has a new id (decided 2026-12-03). */
    readonly migrateTo?: number,
  ) {
    super(`Telegram ${status}: ${description}`);
  }

  /** The person blocked the bot or deleted the chat: stop sending to it. */
  get chatGone(): boolean {
    return this.status === 403 || (this.status === 400 && /chat not found/i.test(this.description));
  }
}

/**
 * Every message the app sends keeps this on the first line and the text on the next.
 * A text that already starts with it is not prefixed again.
 */
export function grokBot(text: string): string {
  return text.startsWith('Grok Bot:\n') ? text : `Grok Bot:\n${text}`;
}

/**
 * Minimal Bot API client. The token sits in the request path, so it is never logged: errors carry
 * the method name and Telegram's description only.
 */
export class TelegramClient {
  constructor(
    private readonly token: string,
    private readonly apiUrl: string,
  ) {}

  async call<T>(method: string, body: object | FormData, signal?: AbortSignal): Promise<T> {
    let res: Response;
    const form = body instanceof FormData;
    try {
      res = await fetch(`${this.apiUrl}/bot${this.token}/${method}`, {
        method: 'POST',
        ...(form ? {} : { headers: { 'Content-Type': 'application/json' } }),
        body: form ? body : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new TelegramError(0, `${method}: network error`);
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: T;
      description?: string;
      parameters?: { retry_after?: number; migrate_to_chat_id?: number };
    } | null;
    if (!res.ok || !data?.ok) {
      throw new TelegramError(
        res.status,
        `${method}: ${data?.description ?? 'request failed'}`,
        data?.parameters?.retry_after,
        data?.parameters?.migrate_to_chat_id,
      );
    }
    return data.result as T;
  }

  sendMessage(
    chatId: bigint | number | string,
    text: string,
    url?: string,
    /** Store and bakery notices keep "Open Haydar". Client notices pass "Open HayPay". */
    button = 'Open Haydar',
  ) {
    return this.call('sendMessage', {
      chat_id: chatId.toString(),
      text: grokBot(text),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(url ? { reply_markup: { inline_keyboard: [[{ text: button, url }]] } } : {}),
    });
  }

  /** A message in a group, in one topic when given, optionally with buttons (decided 2026-12-03). */
  post(
    chatId: bigint | number | string,
    text: string,
    options: { threadId?: number | null; buttons?: InlineButton[][]; replyTo?: number } = {},
  ) {
    return this.call<{ message_id: number }>('sendMessage', {
      chat_id: chatId.toString(),
      text: grokBot(text),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(options.threadId ? { message_thread_id: options.threadId } : {}),
      ...(options.replyTo
        ? { reply_parameters: { message_id: options.replyTo, allow_sending_without_reply: true } }
        : {}),
      ...(options.buttons ? { reply_markup: { inline_keyboard: options.buttons } } : {}),
    });
  }

  /**
   * Decided 2026-12-10: up to ten pictures in one album, each with its caption, uploaded from
   * bytes (multipart), so they need no public address.
   */
  async sendAlbum(
    chatId: bigint | number | string,
    pictures: { bytes: Buffer; type: string; caption: string }[],
    options: { threadId?: number | null } = {},
  ): Promise<void> {
    const form = new FormData();
    form.set('chat_id', chatId.toString());
    if (options.threadId) form.set('message_thread_id', String(options.threadId));
    form.set(
      'media',
      JSON.stringify(
        pictures.map((p, i) => ({
          type: 'photo',
          media: `attach://p${i}`,
          caption: grokBot(p.caption),
          parse_mode: 'HTML',
        })),
      ),
    );
    pictures.forEach((p, i) =>
      form.set(`p${i}`, new Blob([new Uint8Array(p.bytes)], { type: p.type }), `p${i}`),
    );
    await this.call('sendMediaGroup', form);
  }

  /** Replaces a message's text and drops its buttons. */
  edit(chatId: bigint | number | string, messageId: number, text: string) {
    return this.call('editMessageText', {
      chat_id: chatId.toString(),
      message_id: messageId,
      text: grokBot(text),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
  }

  /** Ends the spinner on a pressed button, with a short note when given. */
  answer(callbackQueryId: string, text?: string) {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text, show_alert: true } : {}),
    });
  }
}

export type InlineButton = { text: string; callback_data: string } | { text: string; url: string };
