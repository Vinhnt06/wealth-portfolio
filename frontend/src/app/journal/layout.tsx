import type { Metadata } from 'next';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { JournalProvider } from '../../features/journal/components/JournalProvider';

export const metadata: Metadata = { title: 'Nhật ký giao dịch — YourFin' };

export default function JournalLayout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardLayout>
      <JournalProvider>{children}</JournalProvider>
    </DashboardLayout>
  );
}
