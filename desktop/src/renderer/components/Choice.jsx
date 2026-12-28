// One option in a dialog: a full-width block that turns yellow when picked.
// There's a real radio button inside, so arrow keys and screen readers work.
export default function Choice({ group, title, note, checked, onPick }) {
  return (
    <label className={`choice ${checked ? 'is-picked' : ''}`}>
      <input type="radio" className="sr-only" name={group} checked={checked} onChange={onPick} />
      <strong>{title}</strong>
      <span>{note}</span>
    </label>
  );
}
