import { useEffect, useState } from 'react';
import { api } from '../api';
import { translator } from '../../shared/i18n';
import type { Locale } from '../../shared/types';

type Translate = (key: string) => string;

export function useI18n(): Translate {
  const [t, setT] = useState<Translate>(() => translator('zh-CN'));
  useEffect(() => {
    api().getSettings().then(s => setT(() => translator(s.locale || 'zh-CN')));
    api().onSettingsChanged((s) => setT(() => translator((s.locale as Locale) || 'zh-CN')));
  }, []);
  return t;
}
