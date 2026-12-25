import { Field } from '@/components/form';

interface Props {
  value: string;
  onChange: (value: string) => void;
}

/** Le nom d'un nouveau message. Il ne change plus ensuite : l'app s'en sert. */
export function EventField({ value, onChange }: Props) {
  return (
    <Field
      id="event"
      label="Événement"
      hint="Le nom que l'app enverra. Lettres sans accent, chiffres, points et tirets."
      placeholder="order.shipped"
      pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]*"
      maxLength={80}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete="off"
      required
      autoFocus
    />
  );
}
