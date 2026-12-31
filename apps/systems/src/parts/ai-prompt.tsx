import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import {
  Btn,
  C,
  Card,
  getLocale,
  good,
  Icon,
  LinkBtn,
  Muted,
  Notice,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';

const LANGUAGE = { en: 'English', ko: 'Korean', uz: 'Uzbek', ru: 'Russian' } as const;

/** A ready prompt for the person's own AI assistant, folded until opened. */
export function AiPrompt({
  title,
  intro,
  prompt,
}: {
  title: string;
  intro: string;
  prompt: string;
}) {
  const org = useOrg();
  const go = useOpen();
  const admin = org.role === 'admin';
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // Only admins may see the organization's AI connections.
  const keys = useLoad<{ items: unknown[] }>(admin && open ? '/agent-keys' : null);
  const full = `${prompt.trim()}\n\nAnswer me in ${LANGUAGE[getLocale()]}.`;
  return (
    <Card style={{ paddingVertical: 4 }}>
      <Pressable
        testID="ai-prompt"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <Txt w={600} size={14} style={{ flex: 1 }}>
          ✨ {title}
        </Txt>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </Pressable>
      {open ? (
        <View style={{ gap: 10, paddingBottom: 10 }}>
          <Muted>{intro}</Muted>
          {keys.data && !keys.data.items.length ? (
            <Notice>
              <Txt size={14} color={C.goldInk}>
                {t(
                  'No AI assistant is connected yet. Connect ChatGPT or Claude so it can work in your store for you.',
                )}
              </Txt>
              <LinkBtn label={t('Connect an AI assistant →')} onPress={() => go('/app/ai-keys')} />
            </Notice>
          ) : null}
          {admin ? null : (
            <Muted>
              {t('To let an assistant change things here, ask an admin to connect it.')}
            </Muted>
          )}
          <ScrollView
            nestedScrollEnabled
            accessibilityLabel={t('Prompt for your AI assistant')}
            style={{
              height: 130,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: C.line,
              backgroundColor: C.paper,
            }}
            contentContainerStyle={{ padding: 12 }}
          >
            <Txt size={13} selectable>
              {full}
            </Txt>
          </ScrollView>
          <Btn
            icon={copied ? 'check' : 'copy'}
            label={copied ? t('Copied ✓') : t('Copy prompt')}
            onPress={() =>
              void Clipboard.setStringAsync(full).then(() => {
                good();
                setCopied(true);
              })
            }
          />
          <Muted>{t('Paste it into your AI assistant with your file or photo.')}</Muted>
        </View>
      ) : null}
    </Card>
  );
}
