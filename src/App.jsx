import { useEffect, useMemo, useState } from 'react';
import { Home, CalendarDays, BarChart3, Info, Menu, X } from 'lucide-react';
import CalendarPage from './pages/CalendarPage.jsx';
import MatchPage from './pages/MatchPage.jsx';
import PerformancePage from './pages/PerformancePage.jsx';
import MethodPage from './pages/MethodPage.jsx';
import { fetchMeta } from './lib/api.js';
import { BELGRADE_TZ, todayKeyInBelgrade } from './lib/format.js';

const ROUTES = {
  calendar: { title: 'Kalendar utakmica', path: '#/' },
  performance: { title: 'Uspešnost sistema', path: '#/uspesnost' },
  method: { title: 'Metod i formula', path: '#/metod' },
};

function parseRoute() {
  const raw = window.location.hash || '#/';
  const [path, query] = raw.split('?');
  if (path === '#/' || path === '' || path === '#') return { name: 'calendar', params: {}, query };
  if (path.startsWith('#/dan/')) return { name: 'calendar', params: { date: path.slice(6) }, query };
  if (path.startsWith('#/utakmica/')) {
    const rest = path.slice(11);
    const parts = rest.split('/');
    if (parts.length >= 2) return { name: 'match', params: { date: parts[0], id: parts[1] }, query };
    return { name: 'match', params: { date: todayKeyInBelgrade(), id: parts[0] }, query };
  }
  if (path === '#/uspesnost') return { name: 'performance', params: {}, query };
  if (path === '#/metod') return { name: 'method', params: {}, query };
  return { name: 'calendar', params: {}, query };
}

export default function App() {
  const [route, setRoute] = useState(parseRoute);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [meta, setMeta] = useState(null);

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    fetchMeta().then(setMeta).catch(() => setMeta(null));
  }, []);

  useEffect(() => {
    const title = route.name === 'match' ? 'Utakmica — AI FOOTBALL ANALYST' : ROUTES[route.name]?.title || 'AI FOOTBALL ANALYST';
    document.title = `${title} | AI FOOTBALL ANALYST`;
  }, [route]);

  const go = (name, params = {}) => {
    setMobileNavOpen(false);
    if (name === 'calendar') {
      window.location.hash = params.date ? `#/dan/${params.date}` : '#/';
    } else if (name === 'match') {
      window.location.hash = `#/utakmica/${params.date}/${params.id}`;
    } else if (name === 'performance') {
      window.location.hash = '#/uspesnost';
    } else if (name === 'method') {
      window.location.hash = '#/metod';
    }
  };

  const updatedAtLabel = useMemo(() => {
    if (!meta?.updatedAt) return 'Još nema ažuriranja';
    return new Date(meta.updatedAt).toLocaleString('sr-Latn-RS', { timeZone: BELGRADE_TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'long' });
  }, [meta]);

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="site-header__inner">
          <button className="brand" onClick={() => go('calendar')} aria-label="Početna strana">
            <span className="brand__mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="30" height="30">
                <defs>
                  <linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#c8f560" />
                    <stop offset="1" stopColor="#2dd4bf" />
                  </linearGradient>
                </defs>
                <rect width="32" height="32" rx="10" fill="#07110f" />
                <circle cx="16" cy="16" r="10.5" fill="none" stroke="url(#brandGrad)" strokeWidth="2.2" />
                <path d="M16 5.5a10.5 10.5 0 0 1 0 21 10.5 10.5 0 0 0 0-21z" fill="url(#brandGrad)" />
                <circle cx="12" cy="16" r="1.4" fill="#07110f" />
                <circle cx="20" cy="16" r="1.4" fill="#07110f" />
              </svg>
            </span>
            <span className="brand__text">
              <strong>AI FOOTBALL ANALYST</strong>
              <small>Automatska analiza utakmica</small>
            </span>
          </button>
          <nav className="desktop-nav" aria-label="Glavna navigacija">
            <button className={route.name === 'calendar' ? 'nav-link is-active' : 'nav-link'} onClick={() => go('calendar')}>
              <CalendarDays size={17} /> Kalendar
            </button>
            <button className={route.name === 'performance' ? 'nav-link is-active' : 'nav-link'} onClick={() => go('performance')}>
              <BarChart3 size={17} /> Uspešnost
            </button>
            <button className={route.name === 'method' ? 'nav-link is-active' : 'nav-link'} onClick={() => go('method')}>
              <Info size={17} /> Metod
            </button>
          </nav>
          <div className="header-meta">
            <span className="live-dot" aria-hidden="true" />
            <span>{updatedAtLabel}</span>
            <span className="free-pill">Besplatno</span>
            <a className="partner-link" href="https://milicapricaprice-cell.github.io/milica-geluk-tips/" target="_blank" rel="noopener noreferrer">Partner: MILICA GELUK</a>
          </div>
          <button className="mobile-menu-btn" onClick={() => setMobileNavOpen((v) => !v)} aria-label={mobileNavOpen ? 'Zatvori meni' : 'Otvori meni'}>
            {mobileNavOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {mobileNavOpen && (
          <div className="mobile-nav" role="dialog" aria-label="Mobilna navigacija">
            <button onClick={() => go('calendar')}><CalendarDays size={18} /> Kalendar utakmica</button>
            <button onClick={() => go('performance')}><BarChart3 size={18} /> Uspešnost sistema</button>
            <button onClick={() => go('method')}><Info size={18} /> Metod i formula</button>
          </div>
        )}
      </header>

      <main className="page-main">
        {route.name === 'calendar' && <CalendarPage route={route} go={go} meta={meta} />}
        {route.name === 'match' && <MatchPage route={route} go={go} meta={meta} />}
        {route.name === 'performance' && <PerformancePage go={go} meta={meta} />}
        {route.name === 'method' && <MethodPage go={go} meta={meta} />}
      </main>

      <footer className="site-footer">
        <div className="site-footer__inner">
          <p><strong>AI FOOTBALL ANALYST</strong> je besplatan, automatizovan sistem. Podaci: API-Football (besplatan plan), Football-Data.org i <a href="https://github.com/oladeeayo/open-matchday" target="_blank" rel="noopener noreferrer">open-matchday</a>. Verovatnoće su statističke procene, ne garancija ishoda.</p>
          <p>Partner sajt: <a href="https://milicapricaprice-cell.github.io/milica-geluk-tips/" target="_blank" rel="noopener noreferrer">MILICA GELUK | Football Tips</a> — VIP tipovi i članstvo.</p>
          <p>Igraj odgovorno. 18+. Ovaj sajt nije kladionica i ne prihvata uplate.</p>
        </div>
      </footer>

      <nav className="bottom-nav" aria-label="Mobilna donja navigacija">
        <button className={route.name === 'calendar' ? 'is-active' : ''} onClick={() => go('calendar')}>
          <CalendarDays size={21} /><span>Kalendar</span>
        </button>
        <button className={route.name === 'performance' ? 'is-active' : ''} onClick={() => go('performance')}>
          <BarChart3 size={21} /><span>Uspešnost</span>
        </button>
        <button className={route.name === 'method' ? 'is-active' : ''} onClick={() => go('method')}>
          <Info size={21} /><span>Metod</span>
        </button>
      </nav>
    </div>
  );
}
