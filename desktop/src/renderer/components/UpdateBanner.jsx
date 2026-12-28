// Shows only when an update has downloaded and is ready to install.
export default function UpdateBanner({ update }) {
  if (update && update.state === 'downloading') {
    return (
      <div className="banner" role="status">
        <span className="grow">
          <span className="display">Downloading SameSave {update.version}</span>
          <span className="muted">{update.percent || 0}%. It installs the next time SameSave restarts</span>
        </span>
      </div>
    );
  }
  if (!update || update.state !== 'ready') return null;
  return (
    <div className="banner" role="status">
      <span className="grow">
        <span className="display">SameSave {update.version} is ready</span>
        <span className="muted">
          {update.waiting ? 'Will restart as soon as your games are closed and syncing is done.' : 'It installs automatically next time SameSave quits, or restart now.'}
        </span>
      </span>
      {!update.waiting && (
        <button type="button" className="btn btn-primary" onClick={() => window.samesave.installUpdate()}>Restart now</button>
      )}
    </div>
  );
}
