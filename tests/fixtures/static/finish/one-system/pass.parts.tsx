import { Card, CardContent, CardFooter, CardHeader } from './ui';

export function Panel() {
  return (
    <Card style={{ borderRadius: 8 }}>
      <CardHeader style={{ borderRadius: 2 }} />
      <CardContent style={{ borderRadius: 4 }} />
      <CardFooter style={{ borderRadius: 4 }} />
    </Card>
  );
}
