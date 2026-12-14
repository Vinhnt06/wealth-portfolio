import { SymbolDetail } from '../../../features/journal/components/SymbolDetail';

export default async function JournalSymbolPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  return <SymbolDetail symbol={decodeURIComponent(symbol).toUpperCase()} />;
}
