// Logo A + the name.
import Logo from './Logo.jsx';

export default function Wordmark({ size = 28, textSize = 23 }) {
  return (
    <span className="wordmark" style={{ fontSize: textSize }}>
      <Logo size={size} />
      SameSave
    </span>
  );
}
