export function Form() {
  return (
    <form>
      <img src="logo.png" alt="Logo" />
      <img src="line.png" alt="" />
      <button type="submit">Save</button>
      <button aria-label="Close">
        <svg />
      </button>
      <label htmlFor="name">Name</label>
      <input id="name" type="text" />
      <label>
        Email <input type="email" />
      </label>
    </form>
  );
}
