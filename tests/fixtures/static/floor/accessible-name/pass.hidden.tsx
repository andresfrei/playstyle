export function Page() {
  return (
    <div>
      <img src="a.png" hidden />
      <div aria-hidden="true">
        <img src="b.png" />
        <button>
          <svg />
        </button>
      </div>
      <button hidden>
        <svg />
      </button>
      <input type="hidden" name="token" />
    </div>
  );
}
