import AppErrorBoundary from '@/components/AppErrorBoundary';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import RelayWorkspace from '@/components/RelayWorkspace';

export default function HomePage() {
  return (
    <AppErrorBoundary>
      <FirebaseProvider>
        <RelayWorkspace />
      </FirebaseProvider>
    </AppErrorBoundary>
  );
}
