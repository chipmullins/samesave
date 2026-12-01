// "Game not listed?": walks through learn mode step by step.
//   idle -> choose the program -> waiting -> playing -> scanning -> review -> confirm
import { useState } from 'react';
import { formatBytes } from '../utils/format.js';

const clean = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export default function LearnCard({ learn }) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(fn) {
    setError('');
    setBusy(true);
    try { await fn(); } catch (err) { setError(clean(err)); } finally { setBusy(false); }
  }

  // ----- not started -----
  if (!learn) {
    return (
      <section className="learn" aria-labelledby="learn-h">
        <div className="learn-intro">
          <h2 id="learn-h">Game not listed?</h2>
          <p className="muted">SameSave can learn where any game saves. It watches your save folders while you play once, then asks you to confirm.</p>
        </div>
        <ol className="learn-steps">
          <li><span className="num">1</span><strong>Pick the game</strong><span className="muted small">Its .exe file</span></li>
          <li><span className="num">2</span><strong>Play and save once</strong><span className="muted small">A few minutes is enough</span></li>
          <li><span className="num">3</span><strong>Confirm the folder</strong><span className="muted small">We show what changed</span></li>
        </ol>
        <div className="learn-start">
          <label className="field compact">
            <span>Game name (optional)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Hexfall" maxLength={120} />
          </label>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => window.samesave.startLearning(name || undefined))}>
            Start learning
          </button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    );
  }

  // ----- in progress -----
  const MESSAGES = {
    snapshot: 'Taking a snapshot of your save folders…',
    waiting: `Ready. Start ${learn.gameName} now, play until it saves, then close it.`,
    playing: `${learn.gameName} is running. Save your game, then close it.`,
    scanning: 'Game closed. Looking for what changed…',
  };

  return (
    <section className="learn" aria-live="polite">
      <div className="learn-intro">
        <h2>Learning {learn.gameName}</h2>
        {learn.step !== 'review' && <p className="learn-status"><span className={`pulse ${learn.step === 'playing' ? 'on' : ''}`} />{MESSAGES[learn.step]}</p>}
        {learn.step === 'review' && learn.candidates.length > 0 && <p className="muted">These folders changed while you played. Which one holds the save?</p>}
        {learn.step === 'review' && learn.candidates.length === 0 && (
          <p className="muted">No save folders changed. The game may save to the cloud, the registry, or its own folder. You can set the folder by hand from Your games.</p>
        )}
      </div>

      {learn.step === 'review' && learn.candidates.length > 0 && (
        <div className="candidates" role="radiogroup" aria-label="Save folder">
          {learn.candidates.map((c, i) => (
            <button key={c.folder} type="button" role="radio" aria-checked={picked === c.folder}
              className={`candidate ${picked === c.folder ? 'is-picked' : ''}`} onClick={() => setPicked(c.folder)}>
              <span className="radio" aria-hidden="true" />
              <span className="grow">
                <span className="mono">{c.folder}</span>
                <span className="muted small">{c.files} files · {formatBytes(c.sizeBytes)}{i === 0 && c.nameMatch ? ' · best match' : ''}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="learn-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => window.samesave.cancelLearning())}>Cancel</button>
        {learn.step === 'review' && learn.candidates.length > 0 && (
          <button type="button" className="btn btn-primary" disabled={!picked || busy}
            onClick={() => run(() => window.samesave.confirmLearned(picked, learn.gameName))}>
            {busy ? 'Adding…' : 'Use this folder'}
          </button>
        )}
      </div>
    </section>
  );
}
