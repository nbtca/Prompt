import type { AppContext, View } from '../view.js';
import type { AmbientSpec } from '../ambient.js';
import { ListField } from '../fields/list-field.js';
import { renderSettings, type SettingsViewState } from './settings-render.js';
import {
  applyColorModePreference,
  loadPreferences,
  resetPreferences,
  setColorMode,
  setPictureDetail,
  setIconMode,
  setDecoration,
  type ColorMode,
  type Decoration,
  type PictureDetail,
  type IconMode,
} from '../../config/preferences.js';
import { resetIconCache } from '../../core/icons.js';
import { APP_INFO, URLS } from '../../config/data.js';
import {
  t,
  getCurrentLanguage,
  saveLanguagePreference,
  clearTranslationCache,
  type Language,
} from '../../i18n/index.js';
import { padEndV } from '../../core/text.js';
import { type } from '../../core/theme.js';
import { resetCapabilities } from '../../core/capabilities.js';

let state: SettingsViewState = { mode: 'menu' };

function currentHint(current: boolean, hint: string): { hint?: string } {
  return current ? { hint } : {};
}

function modeLabel(mode: IconMode | ColorMode | PictureDetail): string {
  const theme = t().theme;
  return {
    auto: theme.modeAuto,
    ascii: theme.modeAscii,
    unicode: theme.modeUnicode,
    on: theme.modeOn,
    off: theme.modeOff,
    fine: theme.modeFine,
  }[mode];
}

function decorationLabel(decoration: Decoration): string {
  const theme = t().theme;
  return {
    all: theme.decorationAll,
    home: theme.decorationHome,
    off: theme.decorationOff,
  }[decoration];
}

function modeOptions<T extends IconMode | ColorMode | PictureDetail>(
  modes: readonly T[],
  current: T,
) {
  return modes.map((mode) => ({
    value: mode,
    label: modeLabel(mode),
    ...currentHint(mode === current, t().common.current),
  }));
}

function buildMenuField(statusMessage?: string, focus?: string): SettingsViewState {
  const trans = t();
  const prefs = loadPreferences();
  const currentLang = getCurrentLanguage();
  const options = [
    {
      value: 'language',
      label: trans.language.selectLanguage,
      hint: currentLang === 'zh' ? trans.language.zh : trans.language.en,
    },
    { value: 'icon', label: trans.theme.iconMode, hint: modeLabel(prefs.iconMode) },
    { value: 'color', label: trans.theme.colorMode, hint: modeLabel(prefs.colorMode) },
    { value: 'picture', label: trans.theme.pictureDetail, hint: modeLabel(prefs.pictureDetail) },
    { value: 'decoration', label: trans.theme.decoration, hint: decorationLabel(prefs.decoration) },
    { value: 'reset', label: trans.theme.resetLabel },
    { value: 'about', label: trans.about.title },
  ];
  return {
    mode: 'menu',
    ...(statusMessage === undefined ? {} : { statusMessage }),
    menuField: new ListField({
      options,
      initialIndex: Math.max(
        0,
        options.findIndex((option) => option.value === focus),
      ),
    }),
  };
}

function goToMenu(statusMessage?: string): void {
  state = buildMenuField(statusMessage, state.mode);
}

export const settingsView = {
  id: 'settings',
  title: t().menu.settings,

  load(): Promise<void> {
    goToMenu();
    return Promise.resolve();
  },

  render(ctx: AppContext): string[] {
    return renderSettings(state, ctx.bodyRows, ctx.size.cols);
  },

  ambient(): AmbientSpec | undefined {
    return state.mode === 'menu' ? { kind: 'emblem' } : undefined;
  },

  page(): string {
    return state.mode;
  },

  capturesInput(): boolean {
    return false;
  },

  capturesPageKeys(): boolean {
    return state.mode !== 'about';
  },

  handleBack(): boolean {
    if (state.mode !== 'menu') {
      goToMenu();
      return true;
    }
    return false;
  },

  handleKey(key: string): void {
    const trans = t();
    switch (state.mode) {
      case 'menu': {
        const result = state.menuField?.handleKey(key);
        if (!result?.selected) return;
        if (result.selected === 'language') {
          const currentLang = getCurrentLanguage();
          const options = [
            {
              value: 'zh',
              label: trans.language.zh,
              ...currentHint(currentLang === 'zh', trans.common.current),
            },
            {
              value: 'en',
              label: trans.language.en,
              ...currentHint(currentLang === 'en', trans.common.current),
            },
          ];
          state = {
            mode: 'language',
            subField: new ListField({
              title: trans.language.selectLanguage,
              options,
              initialIndex: currentLang === 'en' ? 1 : 0,
            }),
          };
          return;
        }
        if (result.selected === 'icon') {
          const prefs = loadPreferences();
          const options = modeOptions(['auto', 'ascii', 'unicode'] as const, prefs.iconMode);
          const idx = Math.max(
            0,
            options.findIndex((o) => o.value === prefs.iconMode),
          );
          state = {
            mode: 'icon',
            subField: new ListField({
              title: trans.theme.iconMode,
              options,
              initialIndex: idx,
            }),
          };
          return;
        }
        if (result.selected === 'color') {
          const prefs = loadPreferences();
          const options = modeOptions(['auto', 'on', 'off'] as const, prefs.colorMode);
          const idx = Math.max(
            0,
            options.findIndex((o) => o.value === prefs.colorMode),
          );
          state = {
            mode: 'color',
            subField: new ListField({
              title: trans.theme.colorMode,
              options,
              initialIndex: idx,
            }),
          };
          return;
        }
        if (result.selected === 'picture') {
          const prefs = loadPreferences();
          const options = modeOptions(['ascii', 'fine'] as const, prefs.pictureDetail);
          state = {
            mode: 'picture',
            subField: new ListField({
              title: trans.theme.pictureDetail,
              options,
              initialIndex: Math.max(
                0,
                options.findIndex((o) => o.value === prefs.pictureDetail),
              ),
            }),
          };
          return;
        }
        if (result.selected === 'decoration') {
          const current = loadPreferences().decoration;
          const values = ['all', 'home', 'off'] as const;
          state = {
            mode: 'decoration',
            subField: new ListField({
              title: trans.theme.decoration,
              options: values.map((value) => ({
                value,
                label: decorationLabel(value),
                ...currentHint(value === current, trans.common.current),
              })),
              initialIndex: Math.max(0, values.indexOf(current)),
            }),
          };
          return;
        }
        if (result.selected === 'reset') {
          state = {
            mode: 'reset',
            subField: new ListField({
              title: trans.theme.resetConfirm,
              options: [
                { value: 'reset', label: trans.theme.resetLabel },
                { value: 'cancel', label: trans.common.cancel },
              ],
              initialIndex: 1,
            }),
          };
          return;
        }
        if (result.selected === 'about') {
          const pad = 12;
          const row = (label: string, value: string) => `${padEndV(label, pad)}${value}`;
          state = {
            mode: 'about',
            aboutLines: [
              type.heading(trans.about.title),
              '',
              row(trans.about.project, APP_INFO.name),
              row(trans.about.version, `v${APP_INFO.version}`),
              row(trans.about.description, trans.about.descriptionText),
              '',
              row(trans.about.github, APP_INFO.repository),
              row(trans.about.website, URLS.homepage),
              row(trans.about.email, URLS.email),
              '',
              row(trans.about.license, 'MIT'),
              row(trans.about.author, 'm1ngsama'),
            ],
            backField: new ListField({
              title: '',
              options: [{ value: '__back__', label: trans.common.back }],
            }),
          };
        }
        return;
      }
      case 'language': {
        const result = state.subField?.handleKey(key);
        if (!result?.selected) return;
        const currentLang = getCurrentLanguage();
        if (result.selected !== currentLang) {
          const saved = saveLanguagePreference(result.selected as Language);
          clearTranslationCache();
          goToMenu(saved ? t().language.changed : t().language.changedSessionOnly);
        } else {
          goToMenu();
        }
        return;
      }
      case 'icon': {
        const result = state.subField?.handleKey(key);
        if (!result?.selected) return;
        const saved = setIconMode(result.selected as IconMode);
        resetIconCache();
        resetCapabilities();
        goToMenu(saved ? trans.theme.iconUpdated : trans.theme.iconUpdatedSessionOnly);
        return;
      }
      case 'color': {
        const result = state.subField?.handleKey(key);
        if (!result?.selected) return;
        const saved = setColorMode(result.selected as ColorMode);
        applyColorModePreference(false);
        resetCapabilities();
        goToMenu(saved ? trans.theme.colorUpdated : trans.theme.colorUpdatedSessionOnly);
        return;
      }
      case 'picture': {
        const result = state.subField?.handleKey(key);
        if (!result?.selected) return;
        const saved = setPictureDetail(result.selected as PictureDetail);
        goToMenu(saved ? trans.theme.pictureUpdated : trans.theme.pictureUpdatedSessionOnly);
        return;
      }
      case 'decoration': {
        const result = state.subField?.handleKey(key);
        if (!result?.selected) return;
        const saved = setDecoration(result.selected as Decoration);
        goToMenu(saved ? trans.theme.decorationUpdated : trans.theme.decorationUpdatedSessionOnly);
        return;
      }
      case 'reset': {
        const result = state.subField?.handleKey(key);
        if (!result?.selected) return;
        if (result.selected !== 'reset') {
          goToMenu();
          return;
        }
        const saved = resetPreferences();
        resetIconCache();
        applyColorModePreference(false);
        resetCapabilities();
        goToMenu(saved ? trans.theme.reset : trans.theme.resetSessionOnly);
        return;
      }
      case 'about': {
        const result = state.backField?.handleKey(key);
        if (result?.selected === '__back__') goToMenu();
        return;
      }
      default:
        return;
    }
  },
} satisfies View;
