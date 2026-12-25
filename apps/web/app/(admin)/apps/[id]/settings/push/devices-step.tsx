'use client';

import { Globe, Smartphone, TabletSmartphone } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Choice } from '@/components/assistant-choice';
import { Step } from '@/components/assistant-step';
import { findApp } from '@/lib/push';
import { type Devices, registerDevices } from '@/lib/push-actions';
import { MobileChoice } from './mobile-choice';
import type { StepProps } from './step';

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
        <MobileChoice
          id="android"
          icon={Smartphone}
          name="App Android"
          label="Nom du package"
          hint={
            <>
              <code>applicationId</code>, dans <code>build.gradle</code>.
            </>
          }
          value={android}
          saved={saved.android}
          onChange={(value) => setDevices({ ...devices, android: value })}
        />
        <MobileChoice
          id="ios"
          icon={TabletSmartphone}
          name="App iPhone et iPad"
          label="Bundle ID"
          hint="Dans Xcode, onglet Signing & Capabilities."
          value={ios}
          saved={saved.ios}
          onChange={(value) => setDevices({ ...devices, ios: value })}
        />
      </div>
    </Step>
  );
}
