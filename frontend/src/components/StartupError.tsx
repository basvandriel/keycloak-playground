interface StartupErrorProps {
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
}

export function StartupError({ title, message, actionLabel, onAction }: StartupErrorProps) {
  return (
    <main className="centered-page">
      <section className="startup-error" role="alert">
        <div className="startup-error__icon" aria-hidden="true">
          !
        </div>
        <h1>{title}</h1>
        <p>{message}</p>
        <button type="button" className="button button--primary" onClick={onAction}>
          {actionLabel}
        </button>
      </section>
    </main>
  );
}
