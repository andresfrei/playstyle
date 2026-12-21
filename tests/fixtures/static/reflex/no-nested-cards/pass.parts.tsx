import * as HoverCardPrimitive from '@radix-ui/react-hover-card';
import { Card, CardContent, CardHeader, CardTitle, StatCard, StatCardTitle } from './ui';

export function Panel() {
  return (
    <main>
      <Card>
        <CardHeader>
          <CardTitle>In the header.</CardTitle>
        </CardHeader>
        <CardContent>Content.</CardContent>
      </Card>
      <StatCard>
        <StatCardTitle>Total.</StatCardTitle>
      </StatCard>
      <Card>
        <Card.Header />
      </Card>
      <Card.Root>
        <Card.Header />
      </Card.Root>
      <CardHeader>
        <CardTitle>No Card in this file.</CardTitle>
      </CardHeader>
      <HoverCardPrimitive.Portal>
        <HoverCardPrimitive.Content />
      </HoverCardPrimitive.Portal>
    </main>
  );
}
