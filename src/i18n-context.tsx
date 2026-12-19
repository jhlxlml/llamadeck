import { createContext, useContext, type ReactNode } from 'react';
import { messagesFor } from './i18n';
import type { Language } from './types';

type I18nContextValue = {
  lang: Language;
  t: ReturnType<typeof messagesFor>;
};

const I18nContext = createContext<I18nContextValue>({
  lang: 'zh-CN',
  t: messagesFor('zh-CN'),
});

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  return <I18nContext.Provider value={{ lang: language, t: messagesFor(language) }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
