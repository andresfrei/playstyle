export function Panel() {
  return (
    <div className="card">
      <div className="card" />
      <div className="p-4 product-card" />
      <div className="md:card" />
      <div className="dark:hover:card/50" />
      <div className="!card" />
      <div className="card!" />
      <div className="data-[state=open]:card" />
      <div className="top-card" />
    </div>
  );
}
