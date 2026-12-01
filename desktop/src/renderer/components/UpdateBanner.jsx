// Shows only when an update has downloaded and is ready to install.
export default function UpdateBanner({ update }) {
  if (update && update.state === 'downloading') {
    return (
      <div className="banner quiet" role="status">
        <span className="grow">
          <strong>Downloading SameSave {update.version}</strong>
          <span className="muted small">{update.percent || 0}% · it installs the next time SameSave restarts</span>
        </span>
      </div>
    );
  }
  if (!update || update.state !== 'ready') return null;
  return (
    <div className="banner" role="status">
      <span className="grow">
        <strong>SameSave {update.version} is ready</strong>
        <span className="muted small">
          {update.waiting ? 'Will restart as soon as your games are closed and syncing is done.' : 'It installs automatically next time SameSave quits, or restart now.'}
        </span>
      </span>
      {!update.waiting && (
        <button type="button" className="btn btn-primary btn-small" onClick={() => window.samesave.installUpdate()}>Restart now</button>
      )}
    </div>
  );
}
