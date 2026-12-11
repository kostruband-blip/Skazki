import QuizApp, { type QuizData } from '@appkit/engines/quiz/QuizApp';
import data from '../../app.json';

export default function Page() {
  return <QuizApp data={data as unknown as QuizData } lang="en" />;
}
