// Only navigation belongs in the hash. Never carry drafts, file paths or search text.
import {useCallback, useLayoutEffect, useRef} from 'react';
import {libraryRoute, viewHash} from './browser-preferences';

const tabs = {
  projectScripts: ['script', 'maps', 'materials'],
  projectUsage: ['candidate', 'used'],
  projectMusic: ['songs', 'files'],
  projectAssets: ['character', 'scene', 'prop'],
  promptTemplates: ['fill', 'codex'],
  storyboard: ['edit', 'pending', 'log'],
  duplicates: ['sfx', 'music', 'all'],
  projectVideos: ['all', 'candidate', 'adopted'],
} as const;
type View = keyof typeof tabs;
type Tab<V extends View> = typeof tabs[V][number];
export type Section<V extends View> = {
  tab: Tab<V>; map?: string; list?: boolean; read?: boolean; prompts?: boolean; scope?: 'series' | 'public';
};

function parse<V extends View>(view: V, hash: string): Section<V> {
  const params = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
  const scope = view === 'projectAssets' && params.get('scope');
  const tab = tabs[view].find(x => x === params.get('tab')) ?? tabs[view][0];
  const map = view === 'projectScripts' && tab === 'maps' && params.get('map');
  return {
    tab: tab as Tab<V>,
    scope: scope === 'series' || scope === 'public' ? scope : undefined,
    list: tab === 'maps' && !map && params.get('list') === '1',
    map: map && map.length <= 512 ? map : undefined,
    read: (view === 'storyboard' || !!map) && params.get('read') === '1',
    prompts: view === 'projectVideos' && params.get('mode') === 'prompts',
  };
}

function suffix<V extends View>(view: V, section: Section<V>) {
  const params = new URLSearchParams();
  // Music and asset tabs have a per-browser preference. Even their first tab
  // needs an explicit address when selected, to override a different preference.
  if (section.tab !== tabs[view][0] || view === 'projectMusic' || view === 'projectAssets')
    params.set('tab', section.tab);
  if (view === 'projectScripts' && section.tab === 'maps' && section.map) params.set('map', section.map);
  if (section.tab === 'maps' && !section.map && section.list) params.set('list', '1');
  if (section.read && (params.has('map') || view === 'storyboard')) params.set('read', '1');
  if (view === 'projectAssets' && section.scope) params.set('scope', section.scope);
  if (view === 'projectVideos' && section.prompts) params.set('mode', 'prompts');
  return params.size ? '?' + params.toString() : '';
}

export function sectionHash(view: string, project: string, hash = location.hash) {
  const base = viewHash(view, project);
  const route = libraryRoute(hash);
  if (view === 'comic' && route?.view === view && route.project === project && hash.includes('?')) {
    const input = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
    const safe = new URLSearchParams();
    for (const key of ['book', 'v', 'page', 'mode', 'side']) {
      const value = input.get(key);
      if (value && /^[a-z0-9_-]{1,64}$/.test(value)) safe.set(key, value);
    }
    return base + (safe.size ? '?' + safe : '');
  }
  if (route?.view !== view || !Object.hasOwn(tabs, view) || !hash.includes('?')) return base;
  const section = parse(view as View, hash);
  // Switching episodes keeps the tab, never the old episode's document.
  if (route.project !== null && route.project !== project) {
    section.map = undefined;
    section.list = undefined;
    section.read = false;
    section.scope = undefined;
  }
  return base + suffix(view as View, section);
}

// popstate is delivered after the browser has changed the hash. If a draft
// blocks an episode change we must restore the old tab, not the destination's.
let accepted = '';
export function previousSection(view: string, project: string) {
  const route = libraryRoute(accepted);
  return route?.view === view && route.project === project ? accepted : viewHash(view, project);
}

// Restore on activation/history only. A render or a late response must never
// push the component's defaults over an incoming deep link.
export function useSectionRoute<V extends View>(
  view: V, enabled: boolean, project: string | undefined,
  apply: (section: Section<V>, explicit: boolean) => void,
) {
  const last = useRef('');
  const latest = useRef(apply);
  latest.current = apply;
  useLayoutEffect(() => {
    if (!enabled) return;
    last.current = '';
    function sync() {
      const hash = location.hash;
      const route = libraryRoute(hash);
      if (route?.view !== view || (project !== undefined && route.project !== null && route.project !== project)) return;
      if (last.current === hash) return;
      accepted = last.current = hash;
      latest.current(parse(view, hash), hash.includes('?'));
    }
    // Apply deep links before paint. Only a project switch may still have
    // the previous ID until the parent's layout effect updates the hash.
    sync();
    let live = true;
    queueMicrotask(() => { if (live) sync(); });
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      live = false;
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, [view, enabled, project]);

  return useCallback((section: Section<V>, replace = false) => {
    const route = libraryRoute(location.hash);
    if (!enabled || route?.view !== view || (project !== undefined && route.project !== project)) return;
    const hash = viewHash(view, route.project ?? '') + suffix(view, section);
    accepted = last.current = hash;
    if (hash !== location.hash) {
      if (replace) history.replaceState(history.state, '', hash);
      else history.pushState(history.state, '', hash);
    }
  }, [enabled, project, view]);
}
