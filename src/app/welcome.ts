import { ListField, renderListFieldWithContext } from './fields/list-field.js';
import { glyph, space, type } from '../core/theme.js';
import { wrapAnsiWithIndent } from '../core/text.js';
import {
  clearTranslationCache,
  getCurrentLanguage,
  saveLanguagePreference,
  t,
  type Language,
} from '../i18n/index.js';
import { markOnboarded, setIconMode } from '../config/preferences.js';
import { resetIconCache } from '../core/icons.js';
import { resetCapabilities } from '../core/capabilities.js';

type Step = 'language' | 'icons' | 'tips';

/** The first-run screen: pick a language and icon set, then read four tips. */
export class Welcome {
  private step: Step = 'language';
  private field = this.languageField();

  private languageField(): ListField {
    const trans = t();
    return new ListField({
      title: trans.welcome.language,
      options: [
        { value: 'zh', label: trans.language.zh },
        { value: 'en', label: trans.language.en },
      ],
      initialIndex: getCurrentLanguage() === 'en' ? 1 : 0,
    });
  }

  private iconsField(): ListField {
    const trans = t().welcome;
    return new ListField({
      title: trans.icons,
      options: [
        { value: 'unicode', label: trans.iconsYes },
        { value: 'ascii', label: trans.iconsNo },
      ],
    });
  }

  private tipsField(): ListField {
    return new ListField({ options: [{ value: 'start', label: t().welcome.start }] });
  }

  /** Returns true once the welcome is finished or skipped. */
  handleKey(key: string): boolean {
    if (key === '\x1b') return this.finish();
    const selected = this.field.handleKey(key).selected;
    if (selected === undefined) return false;
    if (this.step === 'language') {
      saveLanguagePreference(selected as Language);
      clearTranslationCache();
      this.step = 'icons';
      this.field = this.iconsField();
      return false;
    }
    if (this.step === 'icons') {
      setIconMode(selected === 'ascii' ? 'ascii' : 'unicode');
      resetIconCache();
      resetCapabilities();
      this.step = 'tips';
      this.field = this.tipsField();
      return false;
    }
    return this.finish();
  }

  private finish(): boolean {
    markOnboarded();
    return true;
  }

  render(cols: number, bodyRows: number): string[] {
    const trans = t().welcome;
    const intro = [
      ...wrapAnsiWithIndent(type.heading(trans.title), cols, space.indent),
      ...wrapAnsiWithIndent(type.hint(trans.body), cols, space.indent),
      '',
    ];
    const tips =
      this.step === 'tips'
        ? [
            ...wrapAnsiWithIndent(type.heading(trans.next), cols, space.indent),
            ...[trans.tipTabs, trans.tipLogin, trans.tipSearch, trans.tipHelp].flatMap((tip) =>
              wrapAnsiWithIndent(`${type.muted(glyph.bullet())} ${tip}`, cols, space.indent),
            ),
            '',
          ]
        : [];
    return renderListFieldWithContext([...intro, ...tips], this.field, bodyRows, cols);
  }

  footerHint(): string {
    const dot = glyph.sep();
    const menu = t().menu;
    return `${glyph.updown()} ${menu.hintMove} ${dot} ${glyph.enter()} ${menu.hintConfirm} ${dot} ${t().welcome.skip} ${dot} q ${menu.hintQuit}`;
  }
}
