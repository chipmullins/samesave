// Logo A + the name, with "Save" in red.
import Logo from './Logo.jsx';

export default function Wordmark({ size = 28, textSize = 19 }) {
  return (
    <span className="wordmark" style={{ fontSize: textSize }}>
      <Logo size={size} />
      <span><span className="wm-same">Same</span><span className="wm-save">Save</span></span>
    </span>
  );
}
