import type { AppDetails } from '@/lib/types';

/** Ce que reçoit chaque étape de l'assistant. */
export interface StepProps {
  app: AppDetails;
  onBack?: () => void;
  onNext: () => void;
}
