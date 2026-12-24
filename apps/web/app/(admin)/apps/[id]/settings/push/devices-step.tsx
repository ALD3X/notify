'use client';

import { Globe, type LucideIcon, Smartphone, TabletSmartphone } from 'lucide-react';
import { type ReactNode, useState, useTransition } from 'react';
import { Field } from '@/components/form';
import { findApp } from '@/lib/push';
import { type Devices, registerDevices } from '@/lib/push-actions';
import { Step, type StepProps } from './step';

type Props = Omit<StepProps, 'onNext'> & { onNext: (devices: Devices) => void };

export function DevicesStep({ app, onBack, onNext }: Props) {
  const saved: Devices = {
    web: Boolean(findApp(app.firebase, 'web')),
    android: findApp(app.firebase, 'android')?.identifier,
    ios: findApp(app.firebase, 'ios')?.identifier,
  };
  const [devices, setDevices] = useState(saved); // undefined : la case n'est pas cochée
  const [error, setError] = useState<{ error: string; link?: string }>();
  const [pending, startTransition] = useTransition();
  const { web, android, ios } = devices;

  function submit() {
    if (!web && android === undefined && ios === undefined) {
      return setError({ error: "Cochez au moins un type d'appareil." });
    }
    if (web === saved.web && android === saved.android && ios === saved.ios) {
      return onNext(devices);
    }
    startTransition(async () => {
      const res = await registerDevices(app.id, devices);
      if (res.ok) onNext(devices);
      else setError(res);
    });
  }

  return (
    <Step
      title="Choisissez les appareils"
      intro="L'app est enregistrée dans Firebase pour chaque type coché. Vous pourrez en ajouter d'autres plus tard."
      onBack={onBack}
      onSubmit={submit}
      pending={pending}
      submit={pending ? 'Enregistrement…' : undefined}
      error={pending ? undefined : error}
    >
      <div className="choices">
        <Choice
          icon={Globe}
          name="Navigateur"
          description="Votre site web, sur ordinateur et sur Android."
          checked={web}
          onChange={(checked) => setDevices({ ...devices, web: checked })}
        />
        <Choice
          icon={Smartphone}
          name="App Android"
          checked={android !== undefined}
          onChange={(checked) =>
            setDevices({ ...devices, android: checked ? (saved.android ?? '') : undefined })
          }
        >
          <Field
            id="android"
            label="Nom du package"
            hint={
              <>
                <code>applicationId</code>, dans <code>build.gradle</code>.
              </>
            }
            placeholder="fr.entreprise.app"
            value={android}
            onChange={(e) => setDevices({ ...devices, android: e.target.value.trim() })}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </Choice>
        <Choice
          icon={TabletSmartphone}
          name="App iPhone et iPad"
          checked={ios !== undefined}
          onChange={(checked) =>
            setDevices({ ...devices, ios: checked ? (saved.ios ?? '') : undefined })
          }
        >
          <Field
            id="ios"
            label="Bundle ID"
            hint="Dans Xcode, onglet Signing & Capabilities."
            placeholder="fr.entreprise.app"
            value={ios}
            onChange={(e) => setDevices({ ...devices, ios: e.target.value.trim() })}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </Choice>
      </div>
    </Step>
  );
}

interface ChoiceProps {
  icon: LucideIcon;
  name: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Ce qu'il faut préciser une fois la case cochée. */
  children?: ReactNode;
}

function Choice({ icon: Icon, name, description, checked, onChange, children }: ChoiceProps) {
  return (
    <div className="choice" data-checked={checked || undefined}>
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
        <Icon aria-hidden />
        <span>
          <strong>{name}</strong>
          {description && <small>{description}</small>}
        </span>
      </label>
      {checked && children}
    </div>
  );
}
