import { useEffect } from 'react';
import { api } from '../api.js';
import { LIVE } from '../config.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSchool } from '../context/SchoolContext.jsx';

// The chat bubble. The chat INTERFACE is Chatwoot's, not ours: this only loads Chatwoot's widget and tells it
// who the logged-in person is. That identity is signed by our server, so the assistant can trust it.
let loadedFrom = null;
export const openChat = () => window.$chatwoot?.toggle?.('open');

export default function ChatWidget() {
  const { user } = useAuth();
  const { school } = useSchool();
  const enabled = LIVE && !!user && user.role !== 'superadmin' && !!school?.chatEnabled;

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false; let cfg = null;
    const identify = () => {
      if (cancelled || !cfg) return;
      try { window.$chatwoot?.setUser(cfg.identifier, { name: cfg.user.name, email: cfg.user.email, identifier_hash: cfg.identifierHash }); } catch { /* the widget is optional */ }
    };
    (async () => {
      try { cfg = await api.get('/chat/config'); } catch { return; }
      if (cancelled || !cfg.enabled) return;
      window.addEventListener('chatwoot:ready', identify);
      if (window.$chatwoot) identify();                              // widget already running (we just changed page)
      else if (loadedFrom !== cfg.baseUrl) {
        loadedFrom = cfg.baseUrl;
        const s = document.createElement('script');
        s.src = `${cfg.baseUrl}/packs/js/sdk.js`; s.async = true;
        s.onload = () => window.chatwootSDK.run({ websiteToken: cfg.websiteToken, baseUrl: cfg.baseUrl });
        s.onerror = () => { loadedFrom = null; };                     // Chatwoot not reachable: the rest of the app still works
        document.body.appendChild(s);
      }
    })();
    return () => { cancelled = true; window.removeEventListener('chatwoot:ready', identify); window.$chatwoot?.reset?.(); }; // forget the person on logout
  }, [enabled, user?.id]);
  return null;
}
