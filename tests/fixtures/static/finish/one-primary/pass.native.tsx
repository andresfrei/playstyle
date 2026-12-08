import { ActionButton } from './ActionButton';

export function Screen({ ready }: { ready: boolean }) {
  return ready ? (
    <ActionButton label="Seguir" variant="primary" onPress={() => {}} />
  ) : (
    <ActionButton label="Reintentar" variant="primary" onPress={() => {}} />
  );
}
