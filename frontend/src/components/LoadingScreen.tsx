import { Spinner } from './Spinner';

export function LoadingScreen({ message }: { message: string }) {
  return (
    <main className="centered-page">
      <div className="loading-card" role="status" aria-live="polite">
        <Spinner large />
        <p>{message}</p>
      </div>
    </main>
  );
}
