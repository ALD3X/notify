import { Download } from 'lucide-react';
import type { FirebaseApp } from '@/lib/types';

const FILES = { web: '', android: 'google-services.json', ios: 'GoogleService-Info.plist' };

/** Le fichier que Firebase donne pour une app mobile, à mettre dans son code. */
export function ConfigFile({ app }: { app: FirebaseApp }) {
  return (
    <a
      className="button secondary"
      href={`data:application/octet-stream;charset=utf-8,${encodeURIComponent(app.config)}`}
      download={FILES[app.platform]}
    >
      <Download aria-hidden />
      {FILES[app.platform]}
    </a>
  );
}
