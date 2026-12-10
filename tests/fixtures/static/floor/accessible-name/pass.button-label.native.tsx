import { Button } from './ui';

export function Retry({ onPress }: { onPress: () => void }) {
  return <Button variant="outline" label="Try again" onPress={onPress} />;
}
