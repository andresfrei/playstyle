import { Card, CardContent, CardHeader, ProductCard } from './ui';

export function Panel() {
  return (
    <main>
      <Card>
        <Card />
      </Card>
      <Card>
        <ProductCard />
      </Card>
      <Card>
        <CardContent>
          <Card />
        </CardContent>
      </Card>
      <Card.Root>
        <Card.Root />
      </Card.Root>
      <Card>
        <CardHeader style={{ borderRadius: 8, backgroundColor: 'white' }} />
      </Card>
    </main>
  );
}
