// The window's root. The background process owns all the data and pushes a
// fresh snapshot whenever something changes; this keeps the latest one and
// shows the sidebar plus the current page.
import { useEffect, useState } from 'react';
import SignInPage from './pages/SignInPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import DetectedGames from './pages/DetectedGames.jsx';
import DevicesPage from './pages/DevicesPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import Sidebar from './components/Sidebar.jsx';
import ConflictDialog from './components/ConflictDialog.jsx';

export default function App() {
  const [state, setState] = useState(null);
  const [page, setPage] = useState('library');
  const [laterIds, setLaterIds] = useState([]); // conflicts put off with "Decide later"
  const [openConflictId, setOpenConflictId] = useState(null);

  useEffect(() => {
    window.samesave.getState().then(setState);
    return window.samesave.onState(setState); // returns the unsubscribe function
  }, []);

  if (!state) return null;
  const os = `os-${window.samesave.platform}`;

  if (!state.signedIn) {
    return <div className={`root ${os}`}><SignInPage defaultApiUrl={state.apiUrl} signedOutReason={state.signedOutReason} onSignedIn={setState} /></div>;
  }

  const detection = state.detection || { results: [] };
  const detectedCount = detection.results.filter((r) => r.status === 'ready' && !r.setUpHere).length;
  // Pop the dialog for a new conflict; after "Decide later", only the banner's Resolve reopens it.
  const conflict = state.conflicts.find((c) => c.gameId === openConflictId)
    || state.conflicts.find((c) => !laterIds.includes(c.gameId));

  return (
    <div className={`root shell ${os}`}>
      <Sidebar page={page} onNavigate={setPage} state={state} detectedCount={detectedCount} />
      <div className="content">
        <div className="titlebar" aria-hidden="true" />
        <main className="content-scroll">
          {page === 'library' && <LibraryPage state={state} onNavigate={setPage} onResolveConflict={setOpenConflictId} />}
          {page === 'detected' && <div className="page"><DetectedGames detection={detection} /></div>}
          {page === 'devices' && <DevicesPage state={state} />}
          {page === 'settings' && <SettingsPage state={state} />}
        </main>
      </div>

      {conflict && (
        <ConflictDialog key={conflict.gameId} conflict={conflict}
          onLater={() => { setLaterIds((ids) => [...ids, conflict.gameId]); setOpenConflictId(null); }} />
      )}
    </div>
  );
}
