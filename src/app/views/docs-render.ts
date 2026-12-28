import { type, space, bodyEdge, glyph } from '../../core/theme.js';
import { fmt, t } from '../../i18n/index.js';
import { type ListField, renderListFieldWithContext } from '../fields/list-field.js';
import { offlineNotice } from '../chrome.js';
import { renderDocsHub, type DocsHubItem } from './docs-hub-render.js';
import type { TextField } from '../fields/text-field.js';
import type { DocLink } from '../../features/docs.js';
import { visualWidth, wrapAnsiWithIndent } from '../../core/text.js';
import { loadingLines } from '../../core/components/spinner.js';
import {
  emptyStateLines,
  loadingStateLines,
  offlineContext,
} from '../../core/components/empty-state.js';

export type DocsMode =
  | 'loading'
  | 'sections'
  | 'files'
  | 'archivedGroups'
  | 'archivedFiles'
  | 'search'
  | 'searchLoading'
  | 'searchResults'
  | 'reader'
  | 'readerLoading'
  | 'error';

export interface DocsViewState {
  mode: DocsMode;
  errorMessage?: string;
  errorField?: ListField;
  stale?: boolean;
  sectionsField?: ListField;
  /** What the front page lists, in the order of `sectionsField`. */
  hubItems?: readonly DocsHubItem[];
  filesField?: ListField;
  archivedGroupsField?: ListField;
  archivedFilesField?: ListField;
  searchField?: TextField;
  searchResultsField?: ListField;
  searchResultsEmpty?: boolean;
  searchProgress?: { done: number; total: number };
  readerTitle?: string;
  readerRender?: (width: number, wide: number) => string[];
  readerLinks?: DocLink[];
  readerLinksField?: ListField;
}

function hintLines(label: string, cols: number): string[] {
  return wrapAnsiWithIndent(type.hint(label), cols, space.indent);
}

const READING_MEASURE = 68;

function renderReader(render: (width: number, wide: number) => string[], cols: number): string[] {
  const room = Math.max(1, bodyEdge(cols) - visualWidth(space.indent));
  const measure = Math.min(READING_MEASURE, room);
  const offset = Math.floor((room - measure) / 2);
  const margin = space.indent + ' '.repeat(offset);
  const body = render(measure, room - offset).map((line) => (line ? `${margin}${line}` : ''));
  const mark = `${glyph.rule().repeat(2)} ${t().docs.readerEnd} ${glyph.rule().repeat(2)}`;
  const pad = ' '.repeat(Math.max(0, Math.floor((measure - visualWidth(mark)) / 2)));
  const fits = body.length > 0 && visualWidth(mark) <= measure;
  return fits ? [...body, '', `${margin}${pad}${type.muted(mark)}`] : body;
}

function listFieldForState(state: DocsViewState): ListField | undefined {
  switch (state.mode) {
    case 'files':
      return state.filesField;
    case 'archivedGroups':
      return state.archivedGroupsField;
    case 'archivedFiles':
      return state.archivedFilesField;
    case 'searchResults':
      return state.searchResultsField;
    case 'reader':
      return state.readerLinksField;
    case 'error':
      return state.errorField;
    case 'sections':
    case 'loading':
    case 'readerLoading':
    case 'search':
    case 'searchLoading':
      return undefined;
  }
}

export function renderDocs(
  state: DocsViewState,
  cols = 80,
  bodyRows = Number.POSITIVE_INFINITY,
): string[] {
  const trans = t();
  const errorContext = state.errorMessage ? [...hintLines(state.errorMessage, cols), ''] : [];
  const emptyContext =
    state.mode === 'searchResults' && state.searchResultsEmpty
      ? [
          ...emptyStateLines(
            'search',
            trans.docs.searchNoResults,
            cols,
            bodyRows -
              errorContext.length -
              (state.searchResultsField?.render(Number.POSITIVE_INFINITY, cols).length ?? 0) -
              1,
          ),
          '',
        ]
      : [];
  let lines: string[];
  switch (state.mode) {
    case 'loading':
      lines = loadingStateLines(trans.common.loading, cols, bodyRows);
      break;
    case 'sections':
      return renderDocsHub(
        {
          items: state.hubItems ?? [],
          selected: state.sectionsField?.selectedIndex ?? 0,
          notice: [...(state.stale ? offlineNotice(cols) : []), ...errorContext],
        },
        bodyRows,
        cols,
      );
    case 'files':
      lines =
        state.filesField?.render(bodyRows, cols) ??
        loadingStateLines(trans.common.loading, cols, bodyRows);
      break;
    case 'archivedGroups':
      lines = state.archivedGroupsField?.render(bodyRows, cols) ?? [];
      break;
    case 'archivedFiles':
      lines =
        state.archivedFilesField?.render(bodyRows, cols) ??
        loadingStateLines(trans.common.loading, cols, bodyRows);
      break;
    case 'search':
      lines = state.searchField?.render(cols) ?? [];
      break;
    case 'searchLoading':
      lines = loadingLines(
        state.searchProgress
          ? fmt(trans.docs.searchProgress, state.searchProgress)
          : trans.docs.searching,
        cols,
      );
      break;
    case 'searchResults':
      lines = state.searchResultsField
        ? renderListFieldWithContext(emptyContext, state.searchResultsField, bodyRows, cols)
        : [];
      break;
    case 'readerLoading':
      lines = loadingLines(trans.docs.loadingFile, cols);
      break;
    case 'reader':
      lines = state.readerLinksField
        ? state.readerLinksField.render(bodyRows, cols)
        : renderReader(state.readerRender ?? (() => []), cols);
      break;
    case 'error': {
      const message = type.body(state.errorMessage ?? trans.docs.loadError);
      const hint = hintLines(trans.docs.offlineHint, cols);
      const plain = [...wrapAnsiWithIndent(message, cols, space.indent), ...hint, ''];
      const fieldRows = state.errorField?.render(Number.POSITIVE_INFINITY, cols).length ?? 0;
      const context = offlineContext(message, hint, plain, cols, bodyRows - fieldRows);
      return state.errorField
        ? renderListFieldWithContext(context, state.errorField, bodyRows, cols)
        : context;
    }
  }
  if (!state.errorMessage) return lines;
  const listField = listFieldForState(state);
  if (!listField) return [...errorContext, ...lines];
  const context =
    state.mode === 'searchResults' && state.searchResultsEmpty
      ? [...errorContext, ...emptyContext]
      : errorContext;
  return renderListFieldWithContext(context, listField, bodyRows, cols);
}
