'use client';

import { TwoFactorSetup } from '@/components/two-factor-setup';

/** Une vraie navigation à la fin : toutes les pages étaient fermées jusqu'ici. */
export const Enroll = () => (
  <TwoFactorSetup
    askPassword={false}
    start="Relier mon téléphone"
    onDone={() => window.location.assign('/')}
  />
);
