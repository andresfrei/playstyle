import { Label } from './ui';

export function Row({ fieldId }: { fieldId: string }) {
  return (
    <div>
      <Label htmlFor={fieldId}>Email</Label>
      <input id={fieldId} type="email" />
      <FormLabel>
        Phone <input type="tel" />
      </FormLabel>
    </div>
  );
}
