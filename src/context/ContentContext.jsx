import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useLiveContent } from '../lib/cms';
import { DEFAULT_CONTENT, mergeContent } from '../data/defaultContent';
import { withBase } from '../data/projects';
import SNAPSHOT from '../data/snapshot.json';

const CACHE_KEY = 'portfolio-content-v1';
const ContentContext = createContext(DEFAULT_CONTENT);

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** Resolves local asset paths (e.g. "/foo.png") against Vite's base URL. */
function resolveAssets(content) {
  return {
    ...content,
    profile: {
      ...content.profile,
      portraitUrl: withBase(content.profile.portraitUrl || ''),
    },
    projects: {
      ...content.projects,
      items: (content.projects.items || []).map((p) => ({
        ...p,
        images: (p.images || []).filter(Boolean).map(withBase),
      })),
    },
  };
}

/**
 * Supplies site content. Saved content (from the editor) streams in from
 * Supabase. Until it arrives, or if the database can't be reached, the site
 * shows the browser's last cached copy, else the snapshot bundled at build
 * time, so a backend outage never blanks the page.
 */
export function ContentProvider({ children }) {
  const live = useLiveContent();

  useEffect(() => {
    if (live.status !== 'ready') return;
    try {
      if (live.content) localStorage.setItem(CACHE_KEY, JSON.stringify(live.content.data));
      else localStorage.removeItem(CACHE_KEY);
    } catch { /* storage unavailable: fine */ }
  }, [live]);

  const value = useMemo(() => {
    const source = live.status === 'ready'
      ? live.content?.data
      : (readCache() ?? SNAPSHOT?.data);
    return resolveAssets(mergeContent(source));
  }, [live]);

  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>;
}

export const useContent = () => useContext(ContentContext);
