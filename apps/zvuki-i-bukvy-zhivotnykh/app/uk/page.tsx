import TrainerApp, { type TrainerData } from '@appkit/engines/trainer/TrainerApp';
import data from '../../app.json';

export default function Page() {
  return <TrainerApp data={data as unknown as TrainerData } lang="uk" />;
}
