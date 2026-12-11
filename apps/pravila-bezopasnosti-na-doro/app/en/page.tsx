import MissionsApp, { type MissionsData } from '@appkit/engines/missions/MissionsApp';
import data from '../../app.json';

export default function Page() {
  return <MissionsApp data={data as unknown as MissionsData } lang="en" />;
}
