import { VideoInformation } from '../../../core/api/api-models';
import { MediaError } from '../media/media-types';
import { SourceChecks } from './source-checks';

describe('SourceChecks', () => {
  type Answer = {
    resolve: (video: Partial<VideoInformation>) => void;
    reject: (e: unknown) => void;
  };
  let answers: Map<string, Answer>;
  let asked: string[];
  let checks: SourceChecks;

  beforeEach(() => {
    answers = new Map();
    asked = [];
    checks = new SourceChecks(
      (id) =>
        new Promise<VideoInformation>((resolve, reject) => {
          asked.push(id);
          answers.set(id, { resolve: (v) => resolve(v as VideoInformation), reject });
        }),
    );
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const own = { isOwner: true, converted: true };

  it('refuses recordings that are not owned or gone', async () => {
    const done = checks.check(['a', 'b', 'c', 'd']);
    await settle();
    answers.get('a')!.resolve(own);
    answers.get('b')!.resolve({ isOwner: false, converted: true });
    answers.get('c')!.reject(new MediaError('not-found', 'x'));
    answers.get('d')!.resolve({ isOwner: true, converted: false });
    await done;
    expect([...checks.refused()]).toEqual([
      ['b', 'not-owner'],
      ['c', 'gone'],
      ['d', 'gone'],
    ]);
  });

  it('asks a few at a time, and each only once', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const done = checks.check(ids);
    void checks.check(['a']);
    await settle();
    expect(asked).toEqual(['a', 'b', 'c', 'd']);
    answers.get('a')!.resolve(own);
    await settle();
    expect(asked).toEqual(['a', 'b', 'c', 'd', 'e']);
    for (const id of ['b', 'c', 'd', 'e']) answers.get(id)!.resolve(own);
    await settle();
    answers.get('f')!.resolve(own);
    await done;
    await checks.check(ids);
    expect(asked).toHaveLength(6);
    expect(checks.refused().size).toBe(0);
  });

  it('asks again when it could not tell, or on retry', async () => {
    let done = checks.check(['a']);
    await settle();
    answers.get('a')!.reject(new MediaError('network', 'x'));
    await done;
    expect(checks.refused().size).toBe(0);
    done = checks.check(['a']);
    await settle();
    answers.get('a')!.resolve({ isOwner: false });
    await done;
    expect(checks.refused().get('a')).toBe('not-owner');

    checks.retry('a');
    expect(checks.refused().size).toBe(0);
    await settle();
    expect(asked).toEqual(['a', 'a', 'a']);
  });

  it('does not ask about recordings that were just added', async () => {
    checks.markChecked('a');
    await checks.check(['a']);
    expect(asked).toEqual([]);
  });
});
