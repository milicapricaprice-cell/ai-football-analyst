import React from 'react';
import { Info, Sigma, Database, ShieldAlert, Clock, Ban } from 'lucide-react';

export default function MethodPage() {
  return (
    <div className="page page--method">
      <section className="hero-card hero-card--compact">
        <div className="hero-card__content">
          <div className="hero-eyebrow">
            <span className="live-dot" aria-hidden="true" />
            <span>Transparentna metodologija</span>
            <span className="free-pill free-pill--soft">Besplatno</span>
          </div>
          <h1 className="hero-title hero-title--small">Metod i formula</h1>
          <p className="hero-subtitle">
            Sve procene su izvedene iz stvarnih podataka i fiksnih formula. Nema skrivenog AI modela i nema nagađanja.
          </p>
        </div>
      </section>

      <section className="panel">
        <div className="panel__head"><h3><Sigma size={18} /> Moja formula za 3+</h3></div>
        <p className="method-lead">
          Formula koristi poslednjih 5 ligaških utakmica domaćina kod kuće i poslednjih 5 ligaških utakmica gosta u gostu.
        </p>
        <div className="formula-code">
          <code>λ_domaćin = (golovi domaćina kod kuće + primljeni golovi gosta u gostu) / 2</code>
          <code>λ_gost = (golovi gosta u gostu + primljeni golovi domaćina kod kuće) / 2</code>
          <code>λ = λ_domaćin + λ_gost</code>
          <code>P(3+) = 1 − e^(−λ) × (1 + λ + λ²/2)</code>
          <code>P(GG) = (1 − e^(−λ_domaćin)) × (1 − e^(−λ_gost))</code>
        </div>
        <p>
          λ je očekivani broj golova u utakmici. Poasonova raspodela pretvara λ u verovatnoću za tačan broj golova, pa se iz toga računaju verovatnoće za 3+, GG, 2+, golove timova i najverovatniji rezultat.
        </p>
        <div className="method-grid">
          <div className="method-card">
            <h4>1X2</h4>
            <p>Verovatnoće pobede, nerešenog i poraza izračunavaju se iz Poasonove raspodele preko λH i λA.</p>
          </div>
          <div className="method-card">
            <h4>GG / NG</h4>
            <p>P(GG) je verovatnoća da oba tima daju makar jedan gol. NG je komplement.</p>
          </div>
          <div className="method-card">
            <h4>2+ i golovi timova</h4>
            <p>Iz iste raspodele računaju se verovatnoće za 2+, kao i da domaćin/gost daju 1+ ili 2+ gola.</p>
          </div>
          <div className="method-card">
            <h4>Prvo poluvreme</h4>
            <p>Koristi se λ/2 za oba tima, uz pretpostavku da se golovi ravnomerno raspoređuju po poluvremenima. To je model, ne stvarni prvi poluvreme.</p>
          </div>
          <div className="method-card">
            <h4>Kombinacije</h4>
            <p>Kombinacije se računaju iz iste matrice rezultata, ne kao proizvod nezavisnih procena.</p>
          </div>
          <div className="method-card">
            <h4>Najverovatniji rezultat</h4>
            <p>Bira se rezultat sa najvećom Poasonovom verovatnoćom, uz prikaz top 3 rezultata.</p>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel__head"><h3><Database size={18} /> Podaci</h3></div>
        <ul className="method-list">
          <li>Glavni izvor je API-Football: raspored, rezultati, timovi, lige, stadioni, povrede/suspenzije i tabela.</li>
          <li>Forma koristi samo ligaške utakmice: domaćin kod kuće, gost u gostu.</li>
          <li>H2H prikazuje do 10 poslednjih međusobnih susreta, uključujući različita takmičenja.</li>
          <li>Analiza se pravi pre početka utakmice, na osnovu podataka dostupnih u tom trenutku.</li>
          <li>Ako podatak nema, sistem prikazuje „Nije dostupno“ umesto da nagađa.</li>
        </ul>
      </section>

      <section className="panel">
        <div className="panel__head"><h3><Clock size={18} /> Ograničenja besplatne verzije</h3></div>
        <ul className="method-list">
          <li>Besplatan plan API-Footballa dozvoljava oko 100 poziva dnevno, pa se priprema oko 10 kompletnih analiza dnevno.</li>
          <li>Prioritet: srpska Super Liga, pa Lige petice i Liga šampiona, pa ostale utakmice.</li>
          <li>Keširane analize se ne troše ponovo.</li>
          <li>Nema kvota, pa nema profit/ROI obračuna.</li>
          <li>Nema plaćenih vesti, transfera, finansija, trenera, taktike, motivacije i značaja bodova.</li>
          <li>Prvo poluvreme je model, ne stvarni poluvremenski podatak.</li>
        </ul>
      </section>

      <section className="panel">
        <div className="panel__head"><h3><ShieldAlert size={18} /> Praćenje uspešnosti</h3></div>
        <ul className="method-list">
          <li>Svaki predlog dobija status po završetku utakmice.</li>
          <li>Ocenjuje se rezultat iz 90 minuta plus nadoknada; produžeci i penali se ne računaju.</li>
          <li>Prvo poluvreme se ocenjuje po poluvremenskom rezultatu.</li>
          <li>Odložena utakmica čeka novi termin; prekinuta je nevažeća.</li>
          <li>Procenat pogodaka = pogodci / (pogodci + promašaji). Nevažeći i utakmice u toku se ne računaju.</li>
        </ul>
      </section>

      <section className="panel panel--warning">
        <div className="panel__head"><h3><Ban size={18} /> Odgovorno igranje</h3></div>
        <p>
          AI FOOTBALL ANALYST je besplatan analitički alat. Verovatnoće su statističke procene i ne garantuju ishod. Ovaj sajt nije kladionica i ne prihvata uplate. Igraj odgovorno. 18+.
        </p>
      </section>
    </div>
  );
}
