import ReaderApp, { type ReaderData } from '@appkit/engines/reader/ReaderApp';
import data from '../../app.json';

export default function Page() {
  return <ReaderApp data={data as unknown as ReaderData } lang="uk" />;
}
